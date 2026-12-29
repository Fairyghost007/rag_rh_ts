// Faire juger les réponses enregistrées par un LLM : fidélité aux passages, pertinence pour la question et, pour
// les questions couvertes, exactitude par rapport à la réponse de référence. Les abstentions ne sont pas jugées ici.
// Les verdicts sont enregistrés au fil de l'eau : une panne réseau ou un quota ne fait pas perdre le travail déjà fait,
// et relancer la commande reprend là où elle s'était arrêtée.
// Lancement : npm run eval:juger -- [--reponses eval/reponses.json] [--sortie eval/jugements.json]
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { config } from "../config.ts";
import { lireJeu } from "../eval/jeu.ts";
import { CRITERES, CRITERES_JUGES, juger, type Jugements } from "../eval/juge.ts";
import { empreinte, lireReponses } from "../eval/reponses.ts";
import { creerLlm } from "../llm.ts";
import { aujourdhui } from "../recherche/passages.ts";

const { values } = parseArgs({
  options: { reponses: { type: "string", default: "eval/reponses.json" }, sortie: { type: "string", default: "eval/jugements.json" } },
});
const modele = config.JUGE_MODEL || config.LLM_MODEL; // JUGE_MODEL vide ou absent : le juge est le modèle de Rhéa
const llm = creerLlm(modele);
const jeu = new Map((await lireJeu()).map((q) => [q.id, q]));
const { reponses } = await lireReponses(values.reponses);
const consignes = empreinte(CRITERES_JUGES.map((c) => CRITERES[c].consigne).join("\n"));
const juge = `${config.LLM_PROVIDER} ${modele}`;
const fichier: Jugements = { date: aujourdhui(), juge, consignes, reponses: values.reponses, jugements: [] };

// Reprendre les verdicts déjà rendus, s'ils portent sur les mêmes réponses, le même juge et les mêmes consignes
if (existsSync(values.sortie)) {
  const precedent = JSON.parse(await readFile(values.sortie, "utf8")) as Jugements;
  if (precedent.reponses === values.reponses && precedent.juge === juge && precedent.consignes === consignes) {
    fichier.jugements = precedent.jugements;
  }
}
const deja = new Set(fichier.jugements.map((j) => `${j.id}|${j.critere}|${j.empreinte}`));
const enregistrer = () => writeFile(values.sortie, `${JSON.stringify(fichier, null, 2)}\n`);

for (const r of reponses.filter((r) => r.abstention === null)) {
  const q = jeu.get(r.id);
  const reference = q?.categorie === "couverte" ? q.reponse : undefined;
  const criteres = reference ? CRITERES_JUGES : (["fidelite", "pertinence"] as const);
  const e = empreinte(r.texte);
  const verdicts = [];
  for (const critere of criteres) {
    const cle = `${r.id}|${critere}|${e}`;
    if (!deja.has(cle)) {
      const j = await juger(llm, critere, { question: r.autonome ?? r.question, reponse: r.texte, passages: r.passages, reference });
      fichier.jugements.push({ id: r.id, empreinte: e, critere, verdict: j.verdict, raison: j.raison });
      deja.add(cle);
      await enregistrer(); // chaque verdict est conservé dès qu'il est rendu
    }
    const j = fichier.jugements.find((x) => `${x.id}|${x.critere}|${x.empreinte}` === cle)!;
    verdicts.push(`${critere} ${j.verdict === null ? "?" : j.verdict ? "oui" : "non"}`);
  }
  console.log(`${r.id}  ${verdicts.join("  ")}`);
}

// Pour chaque critère, la part des réponses jugées qui le passent
console.log(`\nJuge : ${juge}`);
for (const critere of CRITERES_JUGES) {
  const lus = fichier.jugements.filter((j) => j.critere === critere && j.verdict !== null);
  const oui = lus.filter((j) => j.verdict).length;
  const illisibles = fichier.jugements.filter((j) => j.critere === critere && j.verdict === null).length;
  console.log(`${critere.padEnd(11)} ${oui}/${lus.length} (${lus.length ? Math.round((100 * oui) / lus.length) : 0} %)${illisibles ? `, ${illisibles} illisible(s)` : ""}`);
}

await enregistrer();
console.log(`\nVerdicts enregistrés dans ${values.sortie}`);
