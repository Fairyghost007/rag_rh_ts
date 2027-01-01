// Tests de la requête de recherche vectorielle, sans base : le SQL produit et ses valeurs. Lancement : npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { conditions, requete } from "../src/recherche/vectorielle.ts";

test("requete trie sur la distance à la question, avec le filtre d'accès obligatoire", () => {
  const { sql, valeurs } = requete([0.6, 0.8], 3, { acces: ["tous"] });
  assert.match(sql, /WHERE acces = ANY\(\$2\)\s+ORDER BY embedding <=> \$1\s+LIMIT 3$/);
  assert.deepEqual(valeurs, ["[0.6,0.8]", ["tous"]]);
});

test("conditions refuse une liste d'accès absente ou vide", () => {
  assert.throws(() => conditions({ acces: [] } as never, []), /obligatoire/);
  assert.throws(() => conditions({} as never, []), /obligatoire/);
});

test("requete numérote chaque filtre après le vecteur de la question", () => {
  const { sql, valeurs } = requete([0.6, 0.8], 5, { acces: ["tous"], sites: ["nantes"], types: ["faq", "politique"], langue: "fr" });
  assert.match(sql, /WHERE acces = ANY\(\$2\) AND sites && \$3 AND type = ANY\(\$4\) AND langue = \$5/);
  assert.deepEqual(valeurs, ["[0.6,0.8]", ["tous"], ["nantes"], ["faq", "politique"], "fr"]);
});

test("requete garde la version en vigueur à la date demandée, avec une seule valeur pour les deux comparaisons", () => {
  const { sql, valeurs } = requete([0.6, 0.8], 5, { acces: ["tous"], enVigueurLe: "2026-01-15" });
  assert.match(sql, /WHERE acces = ANY\(\$2\) AND date_effet <= \$3 AND \(date_fin IS NULL OR date_fin > \$3\)/);
  assert.deepEqual(valeurs, ["[0.6,0.8]", ["tous"], "2026-01-15"]);
});

test("requete ne garde que les documents dont l'accès est permis", () => {
  const { sql, valeurs } = requete([0.6, 0.8], 5, { enVigueurLe: "2026-10-05", acces: ["tous", "manager"] });
  assert.match(sql, /WHERE acces = ANY\(\$2\) AND date_effet <= \$3 AND \(date_fin IS NULL OR date_fin > \$3\)/);
  assert.deepEqual(valeurs, ["[0.6,0.8]", ["tous", "manager"], "2026-10-05"]);
});
