// Tests du RAG géré de Gemini : attributs et filtres du store, requête file_search et citations.
// Ni clé, ni réseau. Lancement : npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { avecCitations, corpsGemini, lireReponseGemini } from "../src/gere/file-search.ts";
import { attributsDe, filtreEnVigueur, formatDate, SANS_FIN } from "../src/gere/store.ts";
import type { Document } from "../src/ingestion/document.ts";
import { dateDeFin } from "../src/stockage/chunks.ts";

const doc = (id: string, type: "politique" | "accord", date_effet: string, liens: { remplace?: string; remplace_par?: string } = {}): Document => ({
  id,
  source: `${id}.md`,
  titre: id,
  texte: "…",
  metadonnees: { id, titre: id, type, date_effet, acces: "tous", langue: "fr", site: ["lyon", "nantes"], ...liens },
});
const ancien = doc("POL-TT-01", "accord", "2024-01-01", { remplace_par: "POL-TT-02" });
const nouveau = doc("POL-TT-02", "accord", "2026-03-01", { remplace: "POL-TT-01" });
const notes = doc("POL-NF-01", "politique", "2026-01-01");
const parId = new Map([ancien, nouveau, notes].map((d) => [d.id, d]));
const attributs = [ancien, nouveau, notes].map((d) => attributsDe(d, dateDeFin(d, parId)));

// Le filtre Gemini, rejoué en local pour vérifier qu'il retient la bonne version
function passe(a: Record<string, string>, filtre: string): boolean {
  return filtre.split(" AND ").every((partie) => {
    const m = /^\((\w+) <= (\d+)\)$/.exec(partie);
    if (m) return Number(a[m[1]]) <= Number(m[2]);
    const g = /^\((\w+) > (\d+)\)$/.exec(partie);
    if (g) return Number(a[g[1]]) > Number(g[2]);
    if (partie.startsWith("(type = ")) return [...partie.matchAll(/type = "([^"]+)"/g)].some((t) => t[1] === a.type);
    throw new Error(`filtre non rejoué : ${partie}`);
  });
}
const retenus = (f: string) => attributs.filter((a) => passe(a, f)).map((a) => a.document);

test("attributsDe transforme les dates en entiers AAAAMMJJ et donne une fin lointaine au texte jamais remplacé", () => {
  assert.deepEqual(attributs[0], { document: "POL-TT-01", type: "accord", debut: "20240101", fin: "20260301" });
  assert.equal(attributs[1].fin, String(SANS_FIN));
  assert.equal(formatDate("2026-03-01"), 20260301);
});

test("filtreEnVigueur retient la version qui s'appliquait ce jour-là", () => {
  assert.deepEqual(retenus(filtreEnVigueur("2026-01-15")), ["POL-TT-01", "POL-NF-01"]);
  assert.deepEqual(retenus(filtreEnVigueur("2026-10-16")), ["POL-TT-02", "POL-NF-01"]);
  assert.deepEqual(retenus(filtreEnVigueur("2026-03-01")), ["POL-TT-02", "POL-NF-01"]);
  assert.deepEqual(retenus(filtreEnVigueur("2023-06-01")), []);
  assert.deepEqual(retenus(filtreEnVigueur("2026-10-16", ["politique"])), ["POL-NF-01"]);
  assert.throws(() => filtreEnVigueur("15/01/2026"), /AAAA-MM-JJ/);
});

test("corpsGemini déclare l'outil file_search, le store, le filtre et l'historique", () => {
  const corps = corpsGemini(
    {
      systeme: "Tu es Rhéa.", question: "Combien de jours ?", date: "2026-10-16",
      historique: [{ question: "Je suis à Lyon.", reponse: "Très bien." }],
      store: "fileSearchStores/test", filtres: filtreEnVigueur("2026-10-16"),
    },
    { k: 8 },
  );
  assert.equal(corps.systemInstruction.parts[0].text, "Tu es Rhéa.");
  assert.deepEqual(corps.tools, [
    { fileSearch: { fileSearchStoreNames: ["fileSearchStores/test"], topK: 8, metadataFilter: filtreEnVigueur("2026-10-16") } },
  ]);
  const contenus = corps.contents as { role: string; parts: { text: string }[] }[];
  assert.deepEqual(contenus.map((c) => c.role), ["user", "model", "user"]);
  assert.equal(contenus.at(-1)!.parts[0].text, "Date du jour : 2026-10-16\n\nQuestion : Combien de jours ?");
});

test("lireReponseGemini lit le texte, les passages et les positions des citations, et avecCitations les insère", () => {
  const r = lireReponseGemini({
    candidates: [
      {
        content: { parts: [{ text: "Trois jours par semaine. Demandez-le à votre manager." }] },
        groundingMetadata: {
          groundingChunks: [
            { retrievedContext: { title: "POL-TT-02.md", text: "Trois jours par semaine." } },
            { retrievedContext: { title: "FAQ-RH.md", text: "Demandez-le à votre manager." } },
          ],
          groundingSupports: [
            { segment: { text: "Trois jours par semaine.", startIndex: 24 }, groundingChunkIndices: [0] },
            { segment: { text: "Demandez-le à votre manager.", startIndex: 53 }, groundingChunkIndices: [1, 1] },
          ],
        },
      },
    ],
    usageMetadata: { promptTokenCount: 5200, candidatesTokenCount: 60 },
  });
  assert.equal(r.texte, "Trois jours par semaine. Demandez-le à votre manager.");
  assert.deepEqual(r.passages.map((p) => p.document), ["POL-TT-02", "FAQ-RH"]);
  assert.deepEqual(r.citations, [
    { document: "POL-TT-02", index: 24 },
    { document: "FAQ-RH", index: 53 },
  ]);
  assert.deepEqual(r.usage, { entree: 5200, enCache: 0, sortie: 60 });
  assert.equal(
    avecCitations(r.texte, r.citations),
    "Trois jours par semaine.[POL-TT-02] Demandez-le à votre manager.[FAQ-RH]",
  );
});
