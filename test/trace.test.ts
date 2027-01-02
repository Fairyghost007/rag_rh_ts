// Tests de la trace d'une question : étapes imbriquées, durées, décisions instantanées, erreurs caviardées,
// et aucun effet hors trace. Lancement : npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { apercu, avecTrace, etape, nombre, noter, pluriel, Trace } from "../src/trace/trace.ts";

test("les helpers de résumé sont en français", () => {
  assert.equal(nombre(0.61234), "0,612");
  assert.equal(pluriel(1, "candidat"), "1 candidat");
  assert.equal(pluriel(3, "candidat"), "3 candidats");
  assert.equal(apercu("abc", 10), "abc");
  assert.equal(apercu("abcdefghijkl", 5), "abcd…");
});

test("avecTrace enregistre les étapes et leurs enfants, avec durées et écouteur", async () => {
  const evenements: string[] = [];
  const trace = new Trace((e) => evenements.push(e.type));
  await avecTrace(trace, async () => {
    await etape("parent", "Parent", async () => {
      await etape("enfant", "Enfant", async () => 42, (n) => ({ resume: `valeur ${n}` }));
      noter("decision", "Décision", { resume: "seuil dépassé" });
      return "ok";
    }, (r) => ({ resume: `fait : ${r}` }));
  });
  assert.deepEqual(trace.etapes.map((e) => [e.nom, e.parent, e.statut]), [
    ["enfant", 1, "ok"],
    ["decision", 1, "ok"],
    ["parent", null, "ok"],
  ]);
  assert.equal(trace.etapes[0].resume, "valeur 42");
  assert.equal(trace.etapes[1].duree_ms, 0);
  assert.ok(trace.etapes[2].duree_ms >= 0);
  assert.ok(evenements.length >= 6);
});

test("une erreur est notée sans son secret, puis relancée ; une description ratée ne fait pas échouer la question", async () => {
  const trace = new Trace();
  await assert.rejects(
    () => avecTrace(trace, () => etape("outil", "Outil", async () => {
      throw new Error("401 Incorrect API key provided: sk-proj-Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3Ab3");
    }, () => ({ resume: "jamais" }))),
    /Incorrect API key/,
  );
  assert.equal(trace.etapes[0].statut, "erreur");
  assert.match(trace.etapes[0].resume, /\[secret retiré\]/);
  assert.ok(!trace.etapes[0].resume.includes("Ab3Ab3"));

  const sansTrace = await etape("hors-trace", "Hors trace", async () => 7, () => {
    throw new Error("description cassée");
  });
  assert.equal(sansTrace, 7);
});

test("sans trace ouverte, etape et noter ne notent rien", async () => {
  assert.equal(await etape("x", "X", async () => 3, (n) => ({ resume: String(n) })), 3);
  noter("y", "Y", { resume: "rien" });
});
