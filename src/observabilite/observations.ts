// L'observabilité de Rhéa en production : une ligne par question, qui garde de quoi compter et mesurer,
// sans le texte des questions ni des réponses. La question et le matricule deviennent des HMAC calculés
// avec la clé du journal (donnees/journal.cle) : on suit le service jour après jour, sans pouvoir relire
// ce qu'un salarié a demandé. La trace (src/trace/trace.ts) reste l'outil de développement, qui explique
// une réponse précise.
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type pg from "pg";
import { cleDuJournal } from "../agent/journal.ts";

export const SCHEMA_OBSERVATIONS = `
CREATE TABLE IF NOT EXISTS observations (
  id bigserial PRIMARY KEY,
  horodatage timestamptz NOT NULL DEFAULT now(),
  question text NOT NULL,          -- HMAC tronqué, jamais le texte
  salarie text,                    -- pseudonyme HMAC, jamais le matricule
  profil text NOT NULL,
  tokens_entree int NOT NULL DEFAULT 0,
  tokens_sortie int NOT NULL DEFAULT 0,
  sources int NOT NULL DEFAULT 0,
  sans_source boolean NOT NULL DEFAULT false,
  abstention boolean NOT NULL DEFAULT false,
  secondes double precision NOT NULL DEFAULT 0,
  etapes int NOT NULL DEFAULT 0,
  etapes_detail jsonb NOT NULL DEFAULT '[]'::jsonb  -- nom, durée, statut, usage : jamais de résumé ni de texte
);
CREATE TABLE IF NOT EXISTS retours (
  id bigserial PRIMARY KEY,
  horodatage timestamptz NOT NULL DEFAULT now(),
  observation_id bigint NOT NULL REFERENCES observations(id),
  note int NOT NULL CHECK (note BETWEEN 1 AND 5),
  commentaire text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS observations_jour_idx ON observations (horodatage);
`;

export const preparerObservations = (pool: pg.Pool) => pool.query(SCHEMA_OBSERVATIONS);

export const hmacQuestion = (texte: string, cle: Buffer) =>
  createHmac("sha256", cle).update(texte.normalize("NFC").trim().toLowerCase()).digest("hex").slice(0, 16);

export type Observation = {
  question: string;
  salarie?: string | null;
  profil: string;
  tokens_entree: number;
  tokens_sortie: number;
  sources: number;
  sans_source: boolean;
  abstention: boolean;
  secondes: number;
  etapes: number;
  etapes_detail?: { nom: string; duree_ms: number; statut: string }[];
};

export async function enregistrerObservation(pool: pg.Pool, o: Observation, cle?: Buffer): Promise<number> {
  await preparerObservations(pool);
  const secret = cle ?? cleDuJournalSync();
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO observations (question, salarie, profil, tokens_entree, tokens_sortie, sources, sans_source, abstention, secondes, etapes, etapes_detail)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [
      hmacQuestion(o.question, secret),
      o.salarie ? createHmac("sha256", secret).update(o.salarie).digest("hex").slice(0, 16) : null,
      o.profil, o.tokens_entree, o.tokens_sortie, o.sources, o.sans_source, o.abstention,
      o.secondes, o.etapes, JSON.stringify(o.etapes_detail ?? []),
    ],
  );
  return Number(rows[0].id);
}

export async function enregistrerRetour(pool: pg.Pool, observationId: number, note: number, commentaire = ""): Promise<void> {
  if (!Number.isInteger(note) || note < 1 || note > 5) throw new Error("note attendue entre 1 et 5");
  await preparerObservations(pool);
  await pool.query("INSERT INTO retours (observation_id, note, commentaire) VALUES ($1,$2,$3)", [observationId, note, commentaire]);
}

export async function lireObservations(pool: pg.Pool, jours = 30): Promise<{
  questions: number; sans_source: number; abstentions: number; retours: number; note_moyenne: number | null;
  par_jour: { jour: string; questions: number; sans_source: number; tokens_entree: number; tokens_sortie: number; secondes_moy: number }[];
}> {
  await preparerObservations(pool);
  const { rows: totaux } = await pool.query<{
    questions: string; sans_source: string; abstentions: string; retours: string; note_moyenne: string | null;
  }>(
    `SELECT count(*) AS questions,
            count(*) FILTER (WHERE sans_source) AS sans_source,
            count(*) FILTER (WHERE abstention) AS abstentions,
            (SELECT count(*) FROM retours) AS retours,
            (SELECT avg(note) FROM retours) AS note_moyenne
     FROM observations WHERE horodatage >= now() - ($1 || ' days')::interval`,
    [String(jours)],
  );
  const { rows: par_jour } = await pool.query<{
    jour: string; questions: string; sans_source: string; tokens_entree: string; tokens_sortie: string; secondes_moy: string;
  }>(
    `SELECT to_char(horodatage, 'YYYY-MM-DD') AS jour, count(*) AS questions,
            count(*) FILTER (WHERE sans_source) AS sans_source,
            sum(tokens_entree) AS tokens_entree, sum(tokens_sortie) AS tokens_sortie,
            round(avg(secondes)::numeric, 1) AS secondes_moy
     FROM observations WHERE horodatage >= now() - ($1 || ' days')::interval
     GROUP BY 1 ORDER BY 1`,
    [String(jours)],
  );
  const t = totaux[0];
  return {
    questions: Number(t.questions), sans_source: Number(t.sans_source), abstentions: Number(t.abstentions),
    retours: Number(t.retours), note_moyenne: t.note_moyenne ? Number(t.note_moyenne) : null,
    par_jour: par_jour.map((r) => ({
      jour: r.jour, questions: Number(r.questions), sans_source: Number(r.sans_source),
      tokens_entree: Number(r.tokens_entree), tokens_sortie: Number(r.tokens_sortie), secondes_moy: Number(r.secondes_moy),
    })),
  };
}

export async function purgerObservations(pool: pg.Pool, jours = 184): Promise<number> {
  await preparerObservations(pool);
  const { rowCount } = await pool.query("DELETE FROM observations WHERE horodatage < now() - ($1 || ' days')::interval", [String(jours)]);
  return rowCount ?? 0;
}

// La clé du journal, lue de façon synchrone pour enregistrer une observation sans attendre
function cleDuJournalSync(): Buffer {
  const chemin = "donnees/journal.cle";
  try {
    const texte = readFileSync(chemin, "utf8").trim();
    if (/^[0-9a-f]{64}$/i.test(texte)) return Buffer.from(texte, "hex");
  } catch {}
  const cle = createHmac("sha256", "rhea-production").update(new Date().toISOString()).digest();
  mkdirSync(dirname(chemin), { recursive: true });
  writeFileSync(chemin, `${cle.toString("hex")}\n`, { mode: 0o600, flag: "wx" });
  return cle;
}
