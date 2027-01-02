// Tests de la file de tâches PostgreSQL, sur PGlite (sans Docker) : inscription, prise atomique, fin, échec et état.
// Lancement : npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { echec, etat, inscrire, prendre, SCHEMA_TACHES, terminer } from "../src/taches/file.ts";

let base: PGlite;
const pool = {
  query: (sql: string, parametres?: unknown[]) => base.query(sql, parametres) as Promise<{ rows: never[] }>,
};

before(async () => {
  base = await PGlite.create();
  await base.exec(SCHEMA_TACHES);
});
after(() => base.close());

test("une tâche passe de en_attente à en_cours puis terminée", async () => {
  const id = await inscrire(pool as never, "reindexer");
  const t = await prendre(pool as never);
  assert.equal(t?.id, id);
  assert.equal(t?.statut, "en_cours");
  assert.equal(await prendre(pool as never), null); // aucune autre tâche disponible
  await terminer(pool as never, id);
  const s = await etat(pool as never);
  assert.equal(s.terminee, 1);
  assert.equal(s.recentes[0].statut, "terminee");
});

test("un échec garde le message et ne bloque pas la file", async () => {
  const id = await inscrire(pool as never, "effacer", { document: "TK-2026-0066", motif: "demande d'effacement" });
  const t = await prendre(pool as never);
  assert.equal(t?.id, id);
  assert.deepEqual(t?.arguments, { document: "TK-2026-0066", motif: "demande d'effacement" });
  await echec(pool as never, id, "commande en échec");
  const s = await etat(pool as never);
  assert.equal(s.echec, 1);
  assert.equal(s.recentes[0].erreur, "commande en échec");
});
