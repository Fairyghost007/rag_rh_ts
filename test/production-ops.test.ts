// Tests des protections d'exploitation : disjoncteur, limiteur de concurrence, observations (PGlite) et
// clé de cache sémantique. Ni clé ni modèle. Lancement : npm test
import "./env.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { Disjoncteur, duFournisseur } from "../src/charge/disjoncteur.ts";
import { Limiteur } from "../src/charge/limiteur.ts";
import { cleSemantique } from "../src/cache/semantique.ts";
import { SCHEMA_OBSERVATIONS } from "../src/observabilite/observations.ts";

test("duFournisseur distingue une panne d'une demande mal formée", () => {
  assert.equal(duFournisseur({ status: 429 }), true);
  assert.equal(duFournisseur({ status: 503 }), true);
  assert.equal(duFournisseur({ status: 402 }), true);
  assert.equal(duFournisseur(new Error("ECONNRESET")), true);
  assert.equal(duFournisseur({ status: 400, message: "quota exceeded" }), true);
  assert.equal(duFournisseur({ status: 400, message: "invalid request" }), false);
  assert.equal(duFournisseur({ status: 401 }), false);
});

test("le disjoncteur s'ouvre après seuil échecs, puis tente une reprise", async () => {
  let maintenant = 1000;
  const d = new Disjoncteur(2, 10_000, () => maintenant);
  const panne = () => Promise.reject({ status: 503 });
  await assert.rejects(() => d.appeler(panne));
  assert.equal(d.etat, "ferme");
  await assert.rejects(() => d.appeler(panne));
  assert.equal(d.etat, "ouvert");
  await assert.rejects(() => d.appeler(() => Promise.resolve("ok")), /disjoncteur ouvert/);
  maintenant += 10_001;
  assert.equal(await d.appeler(() => Promise.resolve("ok")), "ok");
  assert.equal(d.etat, "ferme");
});

test("le limiteur borne la concurrence et la file d'attente", async () => {
  const l = new Limiteur(1, 1);
  const sortie1 = await l.entrer();
  const attente = l.entrer();
  assert.equal(l.occupation.enAttente, 1);
  await assert.rejects(() => l.entrer(), /Trop de questions en attente/);
  sortie1();
  const sortie2 = await attente;
  assert.equal(l.occupation.enCours, 1);
  sortie2();
  assert.equal(l.occupation.enCours, 0);
});

test("la clé du cache sépare les profils et les modèles", () => {
  assert.notEqual(cleSemantique("salarie", "v5"), cleSemantique("rh", "v5"));
  assert.notEqual(cleSemantique("salarie", "v5"), cleSemantique("salarie", "v6"));
});

test("le schéma d'observations ne garde ni question ni réponse", async () => {
  const base = await PGlite.create();
  for (const instruction of SCHEMA_OBSERVATIONS.split(";").map((s) => s.trim()).filter(Boolean)) {
    await base.query(instruction);
  }
  const { rows } = await base.query<{ nom: string }>(
    "SELECT column_name AS nom FROM information_schema.columns WHERE table_name = 'observations' ORDER BY ordinal_position",
  );
  assert.ok(rows.some((r) => r.nom === "question"));
  assert.ok(rows.some((r) => r.nom === "salarie"));
  assert.ok(rows.some((r) => r.nom === "etapes_detail"));
  assert.ok(!rows.some((r) => ["texte_question", "texte_reponse", "prompt"].includes(r.nom)));
  await base.close();
});
