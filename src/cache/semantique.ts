// Le cache sémantique de Rhéa : une question déjà posée, avec une réponse jugée et la même identité (profil,
// version du prompt), peut être servie sans rappeler le LLM si un vecteur proche existe dans le cache.
// Coupé par défaut (CACHE_SEMANTIQUE=non) : il se mesure avec npm run cache:mesurer avant activation.
import type pg from "pg";
import pgvector from "pgvector/pg";
import { config } from "../config.ts";
import { nomDuModele, vectoriser } from "../embeddings/fournisseurs.ts";
import { empreinte } from "../ingestion/document.ts";

export const SCHEMA_CACHE = `
CREATE TABLE IF NOT EXISTS cache_semantique (
  id bigserial PRIMARY KEY,
  cle text NOT NULL,
  question text NOT NULL,       -- empreinte de la question, jamais son texte
  profil text NOT NULL,
  prompt text NOT NULL,
  modele text NOT NULL,
  reponse text NOT NULL,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  embedding vector(1024),
  cree_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cache_semantique_cle_idx ON cache_semantique (cle);
`;

export const preparerCache = (pool: pg.Pool) => pool.query(SCHEMA_CACHE);

export const active = () => config.CACHE_SEMANTIQUE === "oui";
export const seuil = () => config.CACHE_SEUIL;

// Une clé ne peut être réutilisée que pour les mêmes droits, le même prompt et le même modèle d'embedding
export const cleSemantique = (profil: string, prompt: string) =>
  `${profil}|${prompt}|${nomDuModele()}`;

export type EntreeCache = { reponse: string; sources: string[]; similarite: number; id: number };

export async function chercherCache(pool: pg.Pool, question: string, profil: string, prompt: string): Promise<EntreeCache | null> {
  if (!active()) return null;
  await preparerCache(pool);
  const [vecteur] = await vectoriser([question], "requete");
  const { rows } = await pool.query<{ id: string; reponse: string; sources: string[]; similarite: number }>(
    `SELECT id, reponse, sources, 1 - (embedding <=> $2) AS similarite
     FROM cache_semantique WHERE cle = $1 AND 1 - (embedding <=> $2) >= $3
     ORDER BY embedding <=> $2 LIMIT 1`,
    [cleSemantique(profil, prompt), pgvector.toSql(vecteur), seuil()],
  );
  return rows[0] ? { id: Number(rows[0].id), reponse: rows[0].reponse, sources: rows[0].sources, similarite: Number(rows[0].similarite) } : null;
}

export async function mettreEnCache(pool: pg.Pool, question: string, reponse: string, sources: string[], profil: string, prompt: string): Promise<void> {
  if (!active()) return;
  await preparerCache(pool);
  const [vecteur] = await vectoriser([question], "requete");
  await pool.query(
    `INSERT INTO cache_semantique (cle, question, profil, prompt, modele, reponse, sources, embedding)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [cleSemantique(profil, prompt), empreinte(question), profil, prompt, nomDuModele(), reponse, JSON.stringify(sources), pgvector.toSql(vecteur)],
  );
}

export async function purgerCache(pool: pg.Pool, jours = 30): Promise<number> {
  await preparerCache(pool);
  const { rowCount } = await pool.query("DELETE FROM cache_semantique WHERE cree_le < now() - ($1 || ' days')::interval", [String(jours)]);
  return rowCount ?? 0;
}
