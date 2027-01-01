// Tests du RGPD : masquage avant l'indexation, registre des effacements appliqué par l'ingestion, et destinations
// des données brique par brique. Lancement : npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../src/config.ts";
import { ingerer } from "../src/ingestion/pipeline.ts";
import { destinations } from "../src/rgpd/localisation.ts";
import { inscrire, lireEffacements } from "../src/rgpd/effacements.ts";
import { masquer } from "../src/rgpd/minimisation.ts";

test("masquer retire coordonnées, IBAN, numéro de sécurité sociale et noms complets", () => {
  const { texte, masques } = masquer(
    "Rappelez-moi au 06 39 98 21 47 ou au +33 6 39 98 60 35, ou par claire.martin@exemple.fr. " +
      "IBAN FR76 3000 6000 0112 3456 7890 189. N° de sécurité sociale 2 85 07 69 123 456 78. " +
      "Mon collègue Victor Laine est en arrêt.",
    ["Victor Laine", "Claire Martin"],
  );
  assert.equal(
    texte,
    "Rappelez-moi au [téléphone] ou au [téléphone], ou par [adresse électronique]. " +
      "IBAN [IBAN]. N° de sécurité sociale [n° de sécurité sociale]. Mon collègue [nom] est en arrêt.",
  );
  assert.deepEqual(masques, { IBAN: 1, "sécurité sociale": 1, "adresse électronique": 1, téléphone: 2, nom: 1 });
  // Un montant, une date, un article ne sont pas des numéros de téléphone
  assert.deepEqual(masquer("Le 12/03/2026, 25 jours ouvrés, article 12.3, plafond 45,00 €."), { texte: "Le 12/03/2026, 25 jours ouvrés, article 12.3, plafond 45,00 €.", masques: {} });
  assert.deepEqual(masquer("Vol AF12 vers Lyon demain, à rembourser en note de frais."), { texte: "Vol AF12 vers Lyon demain, à rembourser en note de frais.", masques: {} });
});

test("l'ingestion masque le téléphone et écarte un document inscrit au registre", async () => {
  const racine = await mkdtemp(join(tmpdir(), "rgpd-"));
  try {
    for (const dossier of ["politiques", "accords", "managers", "groupe", "intranet", "faq", "tickets"]) {
      await (await import("node:fs/promises")).mkdir(join(racine, dossier), { recursive: true });
    }
    const base = { date: "2026-10-01", site: "lyon", demandeur: { matricule: "K0101", prenom: "Yanis", nom: "Boucher" },
      categorie: "Paie", traite_par: "K0008", statut: "clos", reponse: "Réponse RH" };
    await writeFile(join(racine, "tickets", "tickets.json"), JSON.stringify([
      { ...base, id: "TK-2026-9101", sujet: "Rappel au 06 39 98 21 47", message: "Rappelez-moi au 06 39 98 21 47." },
      { ...base, id: "TK-2026-9102", sujet: "Autre question", message: "Quelle est la règle sur les congés ?" },
    ]));
    const sortie = join(racine, "documents.jsonl");
    const journal = join(racine, "ingestion.log");
    const effacements = join(racine, "effacements.json");
    const options = { racine, sortie, journal, effacements };
    assert.equal((await ingerer(options)).documents.length, 2);
    assert.equal(await inscrire({ id: "TK-2026-9102", date: "2026-10-19", motif: "demande d'effacement" }, effacements), true);
    assert.equal(await inscrire({ id: "TK-2026-9102", date: "2026-10-20", motif: "demande d'effacement" }, effacements), false);
    assert.deepEqual((await lireEffacements(effacements)).map((e) => e.id), ["TK-2026-9102"]);
    const bilan = await ingerer(options);
    assert.deepEqual(bilan.documents.map((d) => d.id), ["TK-2026-9101"]);
    assert.deepEqual(bilan.effaces, ["TK-2026-9102"]);
    assert.match(bilan.documents[0].texte, /Rappelez-moi au \[téléphone\]/);
    assert.equal(bilan.documents[0].titre, "Rappel au [téléphone]"); // le sujet aussi
    assert.match(await readFile(journal, "utf8"), /EFFACÉ TK-2026-9102/);
  } finally {
    await rm(racine, { recursive: true, force: true });
  }
});

test("destinations : tout reste ici avec la configuration locale ; un fournisseur en ligne se voit", () => {
  const local = {
    LLM_PROVIDER: "groq", LLM_MODEL: "modele-local", JUGE_MODEL: undefined,
    EMBEDDING_PROVIDER: "jina", EMBEDDING_MODEL: "jina-embeddings-v3",
    FILE_SEARCH_MODEL: "gemini-3.5-flash-lite", GEMINI_API_KEY: undefined,
    DATABASE_URL: "postgres://ghoste:ghoste@localhost:5436/ghoste",
  } as unknown as Config;
  const liste = destinations(local);
  assert.deepEqual(liste.map((d) => d.brique), ["génération", "juge d'évaluation", "embeddings", "reclassement", "OCR (Tesseract)", "base de données"]);
  assert.deepEqual(liste.filter((d) => d.locale).map((d) => d.brique), ["OCR (Tesseract)", "base de données"]);
  const avecGemini = destinations({ ...local, GEMINI_API_KEY: "présente" });
  assert.ok(avecGemini.some((d) => d.brique === "file_search (npm run store:…)" && !d.locale));
  assert.ok(avecGemini.some((d) => d.brique === "génération" && d.ou.includes("les serveurs de Groq") && !d.locale));
});
