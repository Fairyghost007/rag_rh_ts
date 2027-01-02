// Le serveur de production de Rhéa : POST /ask répond en flux avec l'agent assemblé une seule fois
// (src/agent/rhea.ts), la même Rhéa que la ligne de commande et l'évaluation. Chaque question porte sa trace
// (src/trace/trace.ts), envoyée événement par événement pour la vue Trace, sans attendre la fin de la réponse.
import { once } from "node:events";
import { readFileSync } from "node:fs";
import http from "node:http";
import type pg from "pg";
import { z } from "zod";
import { agir, type Etape } from "../agent/boucle.ts";
import { assemblerRhea, outilsDeRhea, PROMPT_AGENT } from "../agent/rhea.ts";
import { sourcesCitees } from "../agent/sources.ts";
import { lirePromptSysteme } from "../generation/systeme.ts";
import { pourLeTerminal } from "../ingestion/secrets.ts";
import { sante, limiteur } from "../charge/production.ts";
import { enregistrerObservation } from "../observabilite/observations.ts";
import { profilDuSalarie, type Profil } from "../recherche/droits.ts";
import { avecTrace, Trace, type EvenementTrace } from "../trace/trace.ts";

const TAILLE_MAX = 64 * 1024;
const Question = z.string("la question doit être un texte").trim().min(1, "la question est vide").max(1000, "la question dépasse 1 000 caractères");
const Echange = z.strictObject({
  question: z.string().trim().min(1, "historique : une question est vide").max(1000),
  reponse: z.string().max(4000, "historique : chaque réponse doit être un texte"),
});
const Demande = z.strictObject(
  { question: Question, historique: z.array(Echange).max(3, "historique trop long : 3 échanges au plus").default([]) },
  "attendu : un objet JSON avec la clé question, et l'historique s'il y en a un",
);
const PAGE = readFileSync(new URL("../../public/index.html", import.meta.url));
const PAGE_TRACE = readFileSync(new URL("../../public/trace.html", import.meta.url));

export const evenementSSE = (nom: string, donnees: unknown) => `event: ${nom}\ndata: ${JSON.stringify(donnees)}\n\n`;
const repondreJson = (res: http.ServerResponse, statut: number, corps: object) =>
  void res.writeHead(statut, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(corps));

async function lireJson(req: http.IncomingMessage): Promise<unknown> {
  if (Number(req.headers["content-length"] ?? 0) > TAILLE_MAX) throw new RangeError("corps trop gros");
  const morceaux: Buffer[] = [];
  let taille = 0;
  for await (const morceau of req as AsyncIterable<Buffer>) {
    taille += morceau.length;
    if (taille > TAILLE_MAX) throw new RangeError("corps trop gros");
    morceaux.push(morceau);
  }
  return JSON.parse(Buffer.concat(morceaux).toString("utf8"));
}

export async function creerServeurRhea(pool: pg.Pool): Promise<http.Server> {
  const systeme = await lirePromptSysteme(PROMPT_AGENT);
  const outils = outilsDeRhea(pool);
  return http.createServer(async (req, res) => {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      return void res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE);
    }
    if (req.method === "GET" && req.url === "/trace") {
      return void res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE_TRACE);
    }
    if (req.method === "GET" && req.url === "/sante") return repondreJson(res, sante().statut === "dégradé" ? 503 : 200, sante());
    if (req.method !== "POST" || req.url !== "/ask") return repondreJson(res, 404, { erreur: "inconnu : POST /ask, GET /, GET /trace ou GET /sante" });
    if (!req.headers["content-type"]?.startsWith("application/json")) {
      return repondreJson(res, 415, { erreur: "Content-Type: application/json attendu" });
    }
    // Le matricule en-tête X-Matricule tient lieu de session en local ; le profil se lit dans l'annuaire
    const matricule = req.headers["x-matricule"];
    if (typeof matricule !== "string" || !/^K\d{4}$/.test(matricule)) {
      return repondreJson(res, 401, { erreur: "en-tête X-Matricule attendu : le matricule du salarié connecté" });
    }
    let profil: Profil | null;
    try {
      profil = await profilDuSalarie(pool, matricule);
    } catch (erreur) {
      console.error("Erreur pendant la lecture du profil :", pourLeTerminal(erreur));
      return repondreJson(res, 500, { erreur: "Rhéa n'a pas pu vérifier vos droits. Réessayez dans un instant." });
    }
    if (!profil) return repondreJson(res, 403, { erreur: "matricule inconnu" });

    let demande: z.infer<typeof Demande>;
    try {
      const lue = Demande.safeParse(await lireJson(req));
      if (!lue.success) return repondreJson(res, 400, { erreur: lue.error.issues[0].message });
      demande = lue.data;
    } catch (erreur) {
      const tropGros = erreur instanceof RangeError;
      return repondreJson(res, tropGros ? 413 : 400, { erreur: tropGros ? "corps trop gros" : "JSON invalide" });
    }

    const annulation = new AbortController();
    res.on("close", () => {
      if (res.writableFinished) return;
      annulation.abort();
    });

    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    const ecrire = async (nom: string, donnees: unknown) => {
      if (!res.write(evenementSSE(nom, donnees))) await once(res, "drain", { signal: annulation.signal });
    };
    let liberer: (() => void) | null = null;
    try {
      liberer = await limiteur.entrer();
    } catch {
      return repondreJson(res, 503, { erreur: "serveur surchargé : réessayez dans un instant" });
    }
    const debut = performance.now();
    const trace = new Trace((e: EvenementTrace) => void ecrire("trace", e).catch(() => {}));
    let usageTotal = { entree: 0, enCache: 0, sortie: 0 };
    const etapes: Etape[] = [];
    let reponse = "";
    try {
      const agent = assemblerRhea(outils, { systeme: systeme.texte, matricule, confirmer: undefined });
      const contexte = { date: new Date().toLocaleDateString("sv-SE"), matricule, profil };
      const historique = demande.historique.map((e) => ({ question: e.question, reponse: e.reponse }));
      await avecTrace(trace, async () => {
        for await (const etape of agir(demande.question, agent, contexte, historique)) {
          if (annulation.signal.aborted) return;
          etapes.push(etape);
          if (etape.type === "resultat") {
            await ecrire("appel", { outil: etape.appel.nom, statut: etape.statut, duree_ms: Math.round(etape.duree) });
          } else if (etape.type === "reponse") reponse = etape.texte;
        }
      });
      if (annulation.signal.aborted) return res.end();
      // Les sources citées sont vérifiées contre les passages réellement lus par les outils
      const passages = etapes.flatMap((e) => (e.type === "resultat" ? (e.resultat.passages ?? []) : []));
      const { citees } = sourcesCitees(reponse, passages);
      await ecrire("sources", citees.map((p, i) => ({ numero: i + 1, source: p.id, titre: p.titres.join(" > "), extraits: [] })));
      await ecrire("texte", { texte: reponse });
      const usage = etapes.reduce((t, e) => {
        if (e.type !== "reponse" || !e.usage) return t;
        return { entree: t.entree + e.usage.entree, enCache: t.enCache + e.usage.enCache, sortie: t.sortie + e.usage.sortie };
      }, { entree: 0, enCache: 0, sortie: 0 });
      usageTotal = usage;
      await ecrire("fin", { usage, prompt: `v${systeme.version} ${systeme.empreinte}`, etapes: trace.etapes.length });
    } catch (erreur) {
      if (annulation.signal.aborted) return;
      console.error("Erreur pendant la réponse :", pourLeTerminal(erreur));
      await ecrire("erreur", { message: "Rhéa n'a pas pu terminer sa réponse. Réessayez dans un instant." }).catch(() => {});
    } finally {
      liberer?.();
      // L'observation ne garde que des références, jamais le texte de la question ni de la réponse
      const citations = etapes.flatMap((e) => (e.type === "resultat" ? (e.resultat.passages ?? []) : [])).length;
      await enregistrerObservation(pool, {
        question: demande.question, salarie: matricule, profil,
        tokens_entree: usageTotal.entree, tokens_sortie: usageTotal.sortie,
        sources: citations, sans_source: citations === 0, abstention: reponse === "",
        secondes: Math.round(performance.now() - debut) / 1000,
        etapes: trace.etapes.length,
        etapes_detail: trace.etapes.map((e) => ({ nom: e.nom, duree_ms: e.duree_ms, statut: e.statut })),
      }).catch((erreur) => console.error("Observation :", pourLeTerminal(erreur)));
    }
    res.end();
  });
}
