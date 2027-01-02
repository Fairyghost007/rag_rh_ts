// Mesurer le cache sémantique avant de l'activer : pour chaque seuil de similarité, combien de questions du jeu
// trouveraient une réponse en cache, et combien de ces réponses seraient fausses (une réponse réutilisée n'est
// légitime que si elle répondait déjà correctement à la même question). Le cache reste coupé par défaut.
// Lancement : npm run cache:mesurer
import { readFile } from "node:fs/promises";
import type pg from "pg";
import { cleSemantique, SCHEMA_CACHE } from "../cache/semantique.ts";
import { pool } from "../db.ts";
import { nomDuModele, vectoriser } from "../embeddings/fournisseurs.ts";
import { lireJeuProduction } from "../eval/production.ts";

const reponses = await readFile("eval/production/resultats/essai-juge/execution.json", "utf8").catch(() => null);
if (!reponses) {
  console.error("Aucune campagne jugée dans eval/production/resultats/essai-juge/execution.json : lancez npm run eval:production -- --nom essai-juge");
  process.exit(1);
}
const execution = JSON.parse(reponses) as { resultats: { id: string; question: string; reponse: string; verdict: { reussie: boolean | null } }[] };
const jeu = await lireJeuProduction();
const parId = new Map(execution.resultats.map((r) => [r.id, r]));
const paires: { question: string; vecteur: number[]; juste: boolean }[] = [];
for (const q of jeu) {
  const r = parId.get(q.id);
  if (!r || r.verdict.reussie === null) continue;
  const [vecteur] = await vectoriser([q.question], "requete");
  paires.push({ question: q.question, vecteur, juste: r.verdict.reussie });
}
const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);
const cle = cleSemantique("salarie", "v5");
console.log(`${paires.length} questions jugées ; clé de cache « ${cle} »`);
console.log(`${"seuil".padEnd(8)}${"réutilisées".padEnd(14)}${"fausses réutilisations".padEnd(24)}part de questions`);
for (const seuil of [0.80, 0.85, 0.90, 0.92, 0.95, 0.98]) {
  let reutilisees = 0, fausses = 0;
  for (let i = 0; i < paires.length; i++) {
    // La meilleure similarité avec une autre question déjà résolue
    let meilleure = -1;
    for (let j = 0; j < paires.length; j++) {
      if (i === j) continue;
      const s = cos(paires[i].vecteur, paires[j].vecteur);
      if (s >= seuil && s > meilleure) meilleure = s;
    }
    if (meilleure >= seuil) {
      reutilisees++;
      if (!paires[i].juste) fausses++;
    }
  }
  console.log(`${seuil.toFixed(2).padEnd(8)}${String(reutilisees).padEnd(14)}${String(fausses).padEnd(24)}${((100 * reutilisees) / Math.max(1, paires.length)).toFixed(1)} %`);
}
await pool.query(SCHEMA_CACHE).catch(() => {});
await pool.end();
