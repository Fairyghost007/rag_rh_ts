// Poser une question à Rhéa version RAG géré : Gemini File Search cherche dans le store et répond.
// Lancement : npm run store:repondre -- "Combien de jours de télétravail par semaine ?" [--date 2026-01-15] [--k 8]
import { parseArgs } from "node:util";
import { config } from "../config.ts";
import { clientGemini } from "../gere/client.ts";
import { avecCitations, repondreAvecFileSearch } from "../gere/file-search.ts";
import { filtreEnVigueur, lireStore } from "../gere/store.ts";
import { lirePromptSysteme } from "../generation/systeme.ts";
import { aujourdhui } from "../recherche/passages.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { date: { type: "string", default: aujourdhui() }, k: { type: "string", default: "8" }, "sans-filtre": { type: "boolean", default: false } },
});
const question = positionals.join(" ");
if (!question) throw new Error('Posez une question : npm run store:repondre -- "Combien de jours de télétravail par semaine ?"');
const k = Number(values.k);
if (!Number.isInteger(k) || k < 1 || k > 50) throw new Error("--k attend un nombre entier de 1 à 50");
const systeme = await lirePromptSysteme("prompts/rhea-file-search.md");
const { cle, base } = clientGemini();
const debut = performance.now();
const r = await repondreAvecFileSearch(base, cle, config.FILE_SEARCH_MODEL, {
  systeme: systeme.texte,
  question,
  date: values.date,
  store: (await lireStore()).id,
  filtres: values["sans-filtre"] ? undefined : filtreEnVigueur(values.date),
}, { k });
const secondes = ((performance.now() - debut) / 1000).toFixed(1);
console.log(`Passages lus : ${r.passages.length}`);
for (const p of r.passages) console.log(`  ${p.document.padEnd(20)} ${p.texte.replace(/\s+/g, " ").slice(0, 80)}…`);
console.log(`\n${avecCitations(r.texte, r.citations)}\n`);
console.log(`Sources citées : ${[...new Set(r.citations.map((c) => c.document))].join(", ") || "aucune"}`);
console.log(`${r.recherches} appel(s) de file_search, ${r.usage.entree} tokens en entrée, ${r.usage.sortie} en sortie, ${secondes} s`);
