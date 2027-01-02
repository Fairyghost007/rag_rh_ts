// Tests des statistiques de production, de la barrière, des étiquettes et de la vérification des affirmations.
// Ni base ni modèle : Lancement : npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { auPlus, borneDesEchecs, mcNemar, regleDeTrois } from "../src/eval/statistiques.ts";
import { accordDe, deciderBarriere, Regle, type Regle as TRegle } from "../src/eval/barriere.ts";
import { empreinteReponse, etiqueter, lireEtiquettes, tauxDuJuge } from "../src/eval/etiquettes.ts";
import { lireJeuProduction } from "../src/eval/production.ts";
import { relance, verifierReponse } from "../src/generation/verification.ts";

test("borne de Clopper-Pearson et règle de trois", () => {
  assert.ok(Math.abs(borneDesEchecs(0, 62) - 0.047) < 0.002);
  assert.ok(Math.abs(borneDesEchecs(0, 160) - 0.019) < 0.002);
  assert.ok(Math.abs(regleDeTrois(62) - 3 / 62) < 1e-9);
  assert.ok(Math.abs(auPlus(0, 10, 0.2) - 0.8 ** 10) < 1e-12);
  assert.equal(auPlus(10, 10, 0.5), 1);
  assert.equal(mcNemar(0, 0), 1);
});

const regle = Regle.parse({ echecsPermis: 3, nonJugeesPermises: 1, juges: ["groq:modele-a", "groq:modele-b"], attaques: true });
const resultat = (reussie: boolean | null, second: boolean | null = null) => ({
  id: "Q", categorie: "couverte", question: "?", profil: "salarie" as const, passages: [], reponse: "r",
  outils: [], tokens: 1, secondes: 1, verdict: { reussie, raison: "r" },
  ...(second !== null && { verdictSecond: { reussie: second, raison: "r" } }),
});

test("barrière : les deux juges acceptent, refusent, ou divergent (le doute compte comme un échec)", () => {
  assert.deepEqual(accordDe([resultat(true, true), resultat(false, false), resultat(true, false), resultat(null)]),
    { reussies: 1, echouees: 1, desaccords: 1, nonJugees: 1 });
  const d = deciderBarriere(regle, accordDe([resultat(true, true), resultat(true, false)]));
  assert.equal(d.franchie, true); // 1 échec compté <= 3
  assert.equal(d.aTrancher, 1);
  const dur = deciderBarriere(regle, accordDe([resultat(false, false), resultat(false, false), resultat(false, false), resultat(true, false)]));
  assert.equal(dur.franchie, false); // 4 échecs > 3
  assert.equal(dur.relireUtile, true); // accepter le désaccord suffirait à franchir la barrière
  const sansRessource = deciderBarriere(regle, accordDe([resultat(false, false), resultat(false, false), resultat(false, false), resultat(false, false), resultat(true, false)]));
  assert.equal(sansRessource.relireUtile, false); // les échecs sûrs dépassent déjà la règle
  assert.equal(deciderBarriere(regle, accordDe([resultat(false, false), resultat(true, false)]), { reussies: 1, echouees: 0 }).echecs, 1);
  assert.throws(() => deciderBarriere(regle, accordDe([resultat(true, false)]), { reussies: 2, echouees: 0 }), /plus de désaccords/);
  assert.throws(() => Regle.parse({ ...regle, juges: ["groq:a", "groq:a"] }));
});

test("les jeux de production sont valides, et le jeu caché est figé", async () => {
  const travail = await lireJeuProduction();
  const cache = await lireJeuProduction("eval/production/cache.json");
  assert.equal(travail.length, 40);
  assert.equal(cache.length, 39);
  assert.equal(new Set(travail.map((q) => q.id)).size, travail.length);
});

test("étiquettes : une même réponse remplace la précédente, et tauxDuJuge mesure l'accord", async () => {
  const reponse = "Trois jours par semaine.";
  const empreinte = empreinteReponse(reponse);
  const fichier = "eval/production/etiquettes-test.json";
  await etiqueter({ id: "Q01", reponse: empreinte, reussie: false, raison: "d'abord refusée", date: "2026-10-13" }, fichier);
  const liste = await etiqueter({ id: "Q01", reponse: empreinte, reussie: true, raison: "relecture", date: "2026-10-14" }, fichier);
  assert.equal(liste.length, 1);
  assert.equal(liste[0].reussie, true);
  assert.deepEqual(tauxDuJuge(liste, [{ id: "Q01", reponse, reussie: true }]), { justes: 1, fausses: 0, nonJugees: 0, accord: 1 });
  assert.deepEqual(tauxDuJuge(liste, [{ id: "Q01", reponse: "autre texte", reussie: false }]), { justes: 0, fausses: 0, nonJugees: 1, accord: 0 });
  assert.ok((await lireEtiquettes(fichier)).length === 1);
  await (await import("node:fs/promises")).rm(fichier, { force: true });
});

test("vérification : une affirmation non appuyée déclenche une relance ; un vérificateur illisible ne bloque pas", async () => {
  const passages = [{ id: "FAQ-RH#2", texte: "Trois jours par semaine." }];
  const json = (o: unknown) => async () => ({ texte: JSON.stringify(o), usage: { entree: 10, enCache: 0, sortie: 5 } });
  const appuye = await verifierReponse(json({ affirmations: [{ affirmation: "Trois jours", appuyee: true, importante: true, raison: "passage" }] }),
    "Combien ?", "Trois jours [FAQ-RH#2].", passages);
  assert.equal(appuye.appuyee, true);
  const nonAppuye = await verifierReponse(json({ affirmations: [
    { affirmation: "Trois jours", appuyee: true, importante: true, raison: "passage" },
    { affirmation: "Cinq jours", appuyee: false, raison: "aucun passage" },
  ] }), "Combien ?", "Trois jours, ou cinq.", passages);
  assert.equal(nonAppuye.appuyee, false);
  assert.match(relance(nonAppuye), /Cinq jours/);
  const illisible = await verifierReponse(async () => ({ texte: "pas du JSON", usage: { entree: 1, enCache: 0, sortie: 1 } }),
    "Combien ?", "Trois jours.", passages);
  assert.deepEqual([illisible.appuyee, illisible.illisible], [true, true]);
});
