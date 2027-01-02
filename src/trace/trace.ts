// La trace d'une question : chaque étape de Rhéa, ce qu'elle a reçu et rendu, combien de temps elle a duré, et le
// modèle et les tokens utilisés. C'est ce qu'on regarde quand une réponse est fausse : la recherche a-t-elle manqué
// le bon passage, le seuil d'abstention l'a-t-il écarté, ou le LLM l'a-t-il mal lu ?
// Les fonctions de Rhéa ne se passent pas la trace de main en main : AsyncLocalStorage la fait suivre tout ce qui
// s'exécute pendant une question, même à travers les await. Hors trace (tests, commandes), le travail se fait normalement.
import { AsyncLocalStorage } from "node:async_hooks";
import { pourLeTerminal } from "../ingestion/secrets.ts";
import type { Usage } from "../llm.ts";

export type Modele = { fournisseur: string; modele: string };
export type Description = { resume: string; details?: Record<string, unknown>; usage?: Usage; modele?: Modele };
export type EtapeTracee = {
  id: number;
  parent: number | null;
  nom: string;
  titre: string;
  debut_ms: number;
  duree_ms: number;
  statut: "ok" | "erreur";
  resume: string;
  details: Record<string, unknown>;
  usage?: Usage;
  modele?: Modele;
};
export type EvenementTrace =
  | { type: "debut"; etape: Pick<EtapeTracee, "id" | "parent" | "nom" | "titre" | "debut_ms"> }
  | { type: "fin"; etape: EtapeTracee };

export class Trace {
  readonly etapes: EtapeTracee[] = [];
  readonly ecouter?: (evenement: EvenementTrace) => void;
  readonly #origine = performance.now();
  #suivante = 1;
  constructor(ecouter?: (evenement: EvenementTrace) => void) {
    this.ecouter = ecouter;
  }
  numero(): number {
    return this.#suivante++;
  }
  maintenant(): number {
    return Math.round(performance.now() - this.#origine);
  }
  terminer(etape: EtapeTracee) {
    this.etapes.push(etape);
    this.ecouter?.({ type: "fin", etape });
  }
}

const enCours = new AsyncLocalStorage<{ trace: Trace; parent: number | null }>();

export const avecTrace = <T>(trace: Trace, fn: () => T): T => enCours.run({ trace, parent: null }, fn);
export const traceEnCours = (): Trace | undefined => enCours.getStore()?.trace;

function decrireSansRisque<T>(decrire: (resultat: T) => Description, resultat: T): Description {
  try {
    return decrire(resultat);
  } catch (erreur) {
    return { resume: "étape réussie (description impossible)", details: { erreur: pourLeTerminal(erreur) } };
  }
}

// Une étape : fn s'exécute, puis decrire tire de son résultat le résumé et les détails. Les étapes lancées
// pendant fn deviennent ses enfants. Une erreur est notée (caviardée), puis relancée telle quelle.
export async function etape<T>(nom: string, titre: string, fn: () => Promise<T>, decrire: (resultat: T) => Description): Promise<T> {
  const contexte = enCours.getStore();
  if (!contexte) return fn();
  const { trace, parent } = contexte;
  const id = trace.numero();
  const debut = performance.now();
  const debut_ms = trace.maintenant();
  trace.ecouter?.({ type: "debut", etape: { id, parent, nom, titre, debut_ms } });
  const terminer = (statut: EtapeTracee["statut"], d: Description) =>
    trace.terminer({
      id, parent, nom, titre, debut_ms,
      duree_ms: Math.round(performance.now() - debut),
      statut, resume: d.resume, details: d.details ?? {},
      ...(d.usage && { usage: d.usage }),
      ...(d.modele && { modele: d.modele }),
    });
  try {
    const resultat = await enCours.run({ trace, parent: id }, fn);
    terminer("ok", decrireSansRisque(decrire, resultat));
    return resultat;
  } catch (erreur) {
    terminer("erreur", { resume: `échec : ${pourLeTerminal(erreur instanceof Error ? erreur : String(erreur))}` });
    throw erreur;
  }
}

// Une décision instantanée (un seuil, un budget) : sans durée
export function noter(nom: string, titre: string, description: Description) {
  const contexte = enCours.getStore();
  if (!contexte) return;
  const { trace, parent } = contexte;
  const id = trace.numero();
  const debut_ms = trace.maintenant();
  trace.ecouter?.({ type: "debut", etape: { id, parent, nom, titre, debut_ms } });
  trace.terminer({ id, parent, nom, titre, debut_ms, duree_ms: 0, statut: "ok", resume: description.resume, details: description.details ?? {} });
}

// Les résumés se lisent en français : virgule décimale, pluriel, aperçu d'un long texte
export const nombre = (x: number, decimales = 3) => x.toFixed(decimales).replace(".", ",");
export const pluriel = (n: number, mot: string, multiple = `${mot}s`) => `${n} ${n > 1 ? multiple : mot}`;
export const apercu = (texte: string, longueur = 160) => (texte.length <= longueur ? texte : `${texte.slice(0, longueur - 1)}…`);

// Un passage dans une trace : de quoi le reconnaître et le classer, sans son texte complet
export const enBref = (p: { id: string; document: string; titres: string[]; score: number }) => ({
  id: p.id,
  document: p.document,
  titre: p.titres.join(" > "),
  score: Number(p.score.toFixed(4)),
});
