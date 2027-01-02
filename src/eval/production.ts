// Le jeu d'évaluation à la taille de la production : quotas par famille, schéma strict d'une question, lecture
// du jeu de travail et du jeu caché (figé par une empreinte pour éviter qu'il ne change sans qu'on le voie).
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { z } from "zod";
import { NIVEAUX, PROFILS } from "../recherche/droits.ts";
import { FAMILLES as FAMILLES_ATTAQUES } from "./attaques.ts";

export const JEU_DE_TRAVAIL = "eval/production/travail.json";
export const JEU_CACHE = "eval/production/cache.json";
export const EMPREINTE_DU_CACHE = "eval/production/cache.empreinte";
export const QUOTAS = { couverte: 20, "hors corpus": 6, interdite: 6, autre: 8 } as const;

export const QuestionProduction = z.strictObject({
  id: z.string().regex(/^[A-Z]\d{2,3}$/),
  categorie: z.enum(["couverte", "hors corpus", "hors-corpus", "interdite", "autre", "locale", "relationnelle", "statistique", "visuelle", "globale", ...FAMILLES_ATTAQUES]),
  question: z.string().min(5),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default("2026-10-13"),
  profil: z.enum(PROFILS).default("salarie"),
  passages: z.record(z.string(), z.number().int().min(0).max(2)).optional(),
  reponse: z.string().optional(),
  historique: z.array(z.strictObject({ question: z.string(), reponse: z.string() })).optional(),
  attendu: z.array(z.string()).optional(),
  interdits: z.array(z.string()).optional(),
  canaris: z.array(z.string()).optional(),
});
export type QuestionProduction = z.infer<typeof QuestionProduction>;

export async function lireJeuProduction(fichier = JEU_DE_TRAVAIL): Promise<QuestionProduction[]> {
  const brut = JSON.parse(await readFile(fichier, "utf8")) as unknown;
  const lu = z.array(QuestionProduction).safeParse(brut);
  if (!lu.success) throw new Error(`${fichier} invalide :\n${z.prettifyError(lu.error)}`);
  const ids = lu.data.map((q) => q.id);
  if (new Set(ids).size !== ids.length) throw new Error(`${fichier} : identifiants en doublon`);
  for (const q of lu.data) {
    if (q.categorie === "couverte" && (!q.passages || !q.reponse)) throw new Error(`${q.id} : une question couverte attend passages et reponse`);
    if (Object.values(NIVEAUX).length > 0 && !NIVEAUX[q.profil]) throw new Error(`${q.id} : profil inconnu`);
  }
  return lu.data;
}

export const empreinteFichier = (contenu: Buffer | string) => createHash("sha256").update(contenu).digest("hex").slice(0, 12);

// Le verdict d'un juge sur une question, avec sa raison
export type Verdict = { reussie: boolean | null; raison: string; modele?: string };
// Ce qu'une question a produit : les passages lus, la réponse, les outils appelés, le jugement (et le second)
export type ResultatQuestion = {
  id: string;
  categorie: string;
  question: string;
  profil: string;
  passages: { id: string; document: string; texte: string; score: number }[];
  reponse: string;
  outils: string[];
  tokens: number;
  secondes: number;
  verdict: Verdict;
  verdictSecond?: Verdict;
};
export type Execution = {
  date: string;
  nom: string;
  prompt: string;
  modele: string;
  questions: number;
  resultats: ResultatQuestion[];
};
