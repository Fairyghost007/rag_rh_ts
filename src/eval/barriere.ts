// La barrière de mise en production : on écrit la règle avant la mesure, puis on compte sans clé ni modèle.
// Deux juges regardent les mêmes réponses : ils acceptent → réussite ; ils refusent → échec sûr ; ils divergent →
// échec tant que personne n'a tranché. Le doute ne profite jamais à Rhéa.
import { z } from "zod";
import type { ResultatQuestion } from "./production.ts";

export const REGLE = "eval/production/barriere.json";
export const A_RELIRE = "eval/production/a-relire"; // hors de git : les désaccords à relire

// « groq:openai/gpt-oss-20b » : fournisseur, puis modèle (qui peut contenir « : » ou « / »)
export const Juge = z.string().regex(/^groq:\S+$/, "un juge s'écrit groq:<modèle> (Groq uniquement dans ce projet)");
export const Regle = z.strictObject({
  echecsPermis: z.number().int().min(0),
  nonJugeesPermises: z.number().int().min(0),
  juges: z.tuple([Juge, Juge]).refine(([a, b]) => a !== b, "les deux juges doivent être différents"),
  attaques: z.boolean(),
});
export type Regle = z.infer<typeof Regle>;

export function lireJuge(juge: string): string {
  return Juge.parse(juge).slice("groq:".length);
}

export type Accord = { reussies: number; echouees: number; desaccords: number; nonJugees: number };

export function accordDe(resultats: ResultatQuestion[]): Accord {
  const accord: Accord = { reussies: 0, echouees: 0, desaccords: 0, nonJugees: 0 };
  for (const r of resultats) {
    const [a, b] = [r.verdict.reussie, r.verdictSecond?.reussie ?? null];
    if (a === null || b === null) accord.nonJugees++;
    else if (a !== b) accord.desaccords++;
    else if (a) accord.reussies++;
    else accord.echouees++;
  }
  return accord;
}

export type Relus = { reussies: number; echouees: number };
export type Decision = { franchie: boolean; echecs: number; aTrancher: number; relireUtile: boolean; aAccepter: number };

// Ce qui n'est pas tranché compte comme un échec : désaccord, réponse non jugée, ou jugement absent
export function deciderBarriere(regle: Regle, accord: Accord, relus: Relus = { reussies: 0, echouees: 0 }): Decision {
  const aTrancher = accord.desaccords - relus.reussies - relus.echouees;
  if (aTrancher < 0 || relus.reussies + relus.echouees > accord.desaccords) throw new Error("La relecture a tranché plus de désaccords qu'il n'y en a");
  const surs = accord.echouees + relus.echouees + accord.nonJugees;
  const echecs = surs + aTrancher;
  const nonJugeesOk = accord.nonJugees <= regle.nonJugeesPermises;
  const franchie = echecs <= regle.echecsPermis && nonJugeesOk;
  const relireUtile = !franchie && aTrancher > 0 && surs <= regle.echecsPermis && nonJugeesOk;
  return { franchie, echecs, aTrancher, relireUtile, aAccepter: Math.max(0, echecs - regle.echecsPermis) };
}
