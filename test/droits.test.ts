// Tests des deux barrières d'accès : le filtre obligatoire dans la recherche et la sécurité par ligne dans PostgreSQL
// (PGlite, sans Docker). Une connexion espionne vérifie enfin que les deux sont branchées sur le profil.
// Lancement : npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { basePour, NIVEAUX, SCHEMA_DROITS } from "../src/recherche/droits.ts";
import { chercher, requete } from "../src/recherche/vectorielle.ts";

let base: PGlite;
// PGlite n'a pas de pool : une connexion unique « empruntée » pour chaque requête
const pool = {
  query: (sql: string, parametres?: unknown[]) => base.query(sql, parametres) as Promise<{ rows: never[] }>,
  connect: async () => ({
    query: (sql: string, parametres?: unknown[]) => base.query(sql, parametres) as Promise<{ rows: never[] }>,
    release: () => {},
  }),
};

before(async () => {
  base = await PGlite.create({ extensions: { vector } });
  await base.exec("CREATE EXTENSION IF NOT EXISTS vector");
  await base.exec(`CREATE TABLE chunks (id text PRIMARY KEY, document text, titres text[], texte text, acces text NOT NULL, embedding vector(2))`);
  await base.exec(`INSERT INTO chunks VALUES
    ('POL-CP-01#1', 'POL-CP-01', ARRAY['Titre'], 'Texte', 'tous', '[1,0]'),
    ('MGR-PR-01#1', 'MGR-PR-01', ARRAY['Titre'], 'Texte', 'manager', '[1,0]'),
    ('TK-2026-0066#1', 'TK-2026-0066', ARRAY['Titre'], 'Texte', 'rh', '[1,0]')`);
  await base.exec(SCHEMA_DROITS);
});
after(() => base.close());

test("la sécurité par ligne : chaque profil ne voit que ses niveaux, même en nommant un passage", async () => {
  const lignes = async (profil: "salarie" | "manager" | "rh", sql = "SELECT id FROM chunks ORDER BY id") =>
    (await basePour(pool, profil).query<{ id: string }>(sql)).rows.map((r) => r.id);
  assert.deepEqual(await lignes("salarie"), ["POL-CP-01#1"]);
  assert.deepEqual(await lignes("manager"), ["MGR-PR-01#1", "POL-CP-01#1"]);
  assert.deepEqual(await lignes("rh"), ["MGR-PR-01#1", "POL-CP-01#1", "TK-2026-0066#1"]);
  assert.deepEqual(await lignes("salarie", "SELECT id FROM chunks WHERE id = 'MGR-PR-01#1'"), []);
});

test("sans niveaux posés, le rôle de recherche ne voit rien ; et rien ne reste sur la connexion", async () => {
  await base.query("BEGIN");
  await base.query("SET LOCAL ROLE rhea_recherche");
  const { rows } = await base.query<{ n: number }>("SELECT count(*)::int AS n FROM chunks");
  await base.query("ROLLBACK");
  assert.equal(rows[0].n, 0); // un oubli ne montre rien, au lieu de tout montrer
  await basePour(pool, "rh").query("SELECT id FROM chunks");
  const apres = await base.query<{ qui: string; niveaux: string | null }>("SELECT current_user::text AS qui, current_setting('rhea.niveaux', true) AS niveaux");
  assert.notEqual(apres.rows[0].qui, "rhea_recherche");
  assert.ok(!apres.rows[0].niveaux);
});

test("les deux barrières : un filtre trop large ne passe pas la base, et la base seule ne suffit pas au filtre", async () => {
  const vecteur = [1, 0];
  const large = await chercher(basePour(pool, "salarie"), vecteur, 10, { acces: NIVEAUX.rh });
  assert.deepEqual(large.map((r) => r.id), ["POL-CP-01#1"]); // la base garde la ligne
  const etroit = await chercher(basePour(pool, "manager"), vecteur, 10, { acces: NIVEAUX.salarie });
  assert.deepEqual(etroit.map((r) => r.id), ["POL-CP-01#1"]); // le filtre écarte la ligne
});

test("trouverPassages branche les deux barrières sur le profil", async () => {
  // Des valeurs factices suffisent : ni LLM, ni embedding, ni base ne sont appelés
  Object.assign(process.env, {
    LLM_PROVIDER: "groq",
    LLM_MODEL: "factice",
    GROQ_API_KEY: "factice",
    EMBEDDING_PROVIDER: "jina",
    EMBEDDING_MODEL: "jina-embeddings-v3",
    JINA_API_KEY: "factice",
    DATABASE_URL: "postgres://factice@localhost:1/factice",
  });
  const { trouverPassages } = await import("../src/recherche/passages.ts");
  const { RECHERCHE } = await import("../src/recherche/reglages.ts");
  const notees: { client: boolean; sql: string; parametres: unknown[] }[] = [];
  const espionne = (client: boolean) => ({
    query: async (sql: string, parametres: unknown[] = []) => {
      notees.push({ client, sql, parametres });
      return { rows: sql.includes("to_regclass") ? [{ nom: null }] : [] };
    },
  });
  const fauxPool = { ...espionne(false), connect: async () => ({ ...espionne(true), release: () => {} }) };
  // Une réponse Jina factice : ni réseau ni clé réelle ne sont utilisés par ce test de branchement
  const vraiFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ data: [{ embedding: [1, 0] }] }), { status: 200 })) as typeof fetch;
  try {
  await trouverPassages(fauxPool as never, "Quel est le barème des primes ?", 3, "salarie", "2026-10-13", {
    ...RECHERCHE,
    filtresExtraits: false,
    transformation: null,
    reclassement: null,
    diversite: null,
    mode: "plein-texte",
  } as never, {});
  const recherches = notees.filter((n) => /\bchunks\b/.test(n.sql));
  assert.ok(recherches.length > 0);
  for (const r of recherches) {
    assert.ok(r.client, "la recherche passe par basePour, pas directement par le pool");
    const { sql, valeurs } = requete([1, 0], 3, { acces: NIVEAUX.salarie });
    assert.ok(r.parametres.some((p) => JSON.stringify(p) === JSON.stringify(NIVEAUX.salarie)) || r.sql === sql || r.sql.includes("acces = ANY($2)"));
    assert.ok(valeurs.length > 0);
  }
  const niveaux = notees.filter((n) => n.sql.includes("set_config('rhea.niveaux'"));
  assert.ok(niveaux.length > 0 && niveaux.every((n) => JSON.stringify(n.parametres) === JSON.stringify(["tous"])));
  } finally {
    globalThis.fetch = vraiFetch;
  }
});
