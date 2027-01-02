// La file de tâches dans PostgreSQL : le serveur n'attend jamais une ingestion. Il inscrit une tâche, le travailleur
// la prend plus tard. La base est déjà là : pas de service de plus à surveiller.
// Une tâche passe par en_attente → en_cours → terminee | echec. FOR UPDATE SKIP LOCKED permet plusieurs travailleurs
// sans qu'aucun ne prenne la même tâche.
import type pg from "pg";

export const SCHEMA_TACHES = `
CREATE TABLE IF NOT EXISTS taches (
  id bigserial PRIMARY KEY,
  nom text NOT NULL CHECK (nom IN ('reindexer', 'effacer', 'drive', 'gmail')),
  arguments jsonb NOT NULL DEFAULT '{}'::jsonb,
  statut text NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'en_cours', 'terminee', 'echec')),
  cree_le timestamptz NOT NULL DEFAULT now(),
  pris_le timestamptz,
  fini_le timestamptz,
  erreur text
);
CREATE INDEX IF NOT EXISTS taches_en_attente_idx ON taches (id) WHERE statut = 'en_attente';
`;

export type Tache = {
  id: number;
  nom: "reindexer" | "effacer" | "drive" | "gmail";
  arguments: Record<string, unknown>;
  statut: "en_attente" | "en_cours" | "terminee" | "echec";
  cree_le: Date;
  pris_le: Date | null;
  fini_le: Date | null;
  erreur: string | null;
};

export const preparerFile = async (pool: pg.Pool) => {
  for (const instruction of SCHEMA_TACHES.split(";").map((s) => s.trim()).filter(Boolean)) await pool.query(instruction);
};

export async function inscrire(pool: pg.Pool, nom: Tache["nom"], args: Record<string, unknown> = {}): Promise<number> {
  await preparerFile(pool);
  const { rows } = await pool.query<{ id: string }>("INSERT INTO taches (nom, arguments) VALUES ($1, $2) RETURNING id", [nom, JSON.stringify(args)]);
  return Number(rows[0].id);
}

// Prendre la plus ancienne tâche en attente, de façon atomique
export async function prendre(pool: pg.Pool): Promise<Tache | null> {
  await preparerFile(pool);
  const { rows } = await pool.query<Tache>(`
    UPDATE taches SET statut = 'en_cours', pris_le = now()
    WHERE id = (SELECT id FROM taches WHERE statut = 'en_attente' ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
    RETURNING *`);
  return rows[0] ?? null;
}

export async function terminer(pool: pg.Pool, id: number): Promise<void> {
  await pool.query("UPDATE taches SET statut = 'terminee', fini_le = now() WHERE id = $1", [id]);
}

export async function echec(pool: pg.Pool, id: number, message: string): Promise<void> {
  await pool.query("UPDATE taches SET statut = 'echec', fini_le = now(), erreur = $2 WHERE id = $1", [id, message]);
}

export async function etat(pool: pg.Pool): Promise<{ en_attente: number; en_cours: number; terminee: number; echec: number; recentes: Tache[] }> {
  await preparerFile(pool);
  const { rows: comptes } = await pool.query<{ statut: string; n: string }>("SELECT statut, count(*) AS n FROM taches GROUP BY statut");
  const compte = (statut: string) => Number(comptes.find((c) => c.statut === statut)?.n ?? 0);
  const { rows: recentes } = await pool.query<Tache>("SELECT * FROM taches ORDER BY id DESC LIMIT 10");
  return { en_attente: compte("en_attente"), en_cours: compte("en_cours"), terminee: compte("terminee"), echec: compte("echec"), recentes };
}
