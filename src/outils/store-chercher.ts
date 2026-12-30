// Chercher dans le store Gemini sans rien générer de libre : les passages que file_search trouve pour une question,
// avec le filtre des versions en vigueur. Gemini ne rend pas de score de similarité (score 0 affiché).
// Lancement : npm run store:chercher -- "Combien de jours de télétravail par semaine ?" [--date 2026-01-15]
import { parseArgs } from "node:util";
import { clientGemini, geminiFetch } from "../gere/client.ts";
import { lireReponseGemini, type ReponseGemini } from "../gere/file-search.ts";
import { filtreEnVigueur, lireStore, SANS_FIN } from "../gere/store.ts";
import { config } from "../config.ts";
import { aujourdhui } from "../recherche/passages.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    date: { type: "string", default: aujourdhui() },
    type: { type: "string" },
    k: { type: "string", default: "8" },
    "sans-filtre": { type: "boolean", default: false },
  },
});
const question = positionals.join(" ");
if (!question) throw new Error('Posez une question : npm run store:chercher -- "Combien de jours de télétravail par semaine ?"');
const k = Number(values.k);
if (!Number.isInteger(k) || k < 1 || k > 50) throw new Error("--k attend un nombre entier de 1 à 50");
const { cle, base } = clientGemini();
const store = await lireStore();
const filtre = values["sans-filtre"] ? undefined : filtreEnVigueur(values.date, values.type ? values.type.split(",") : []);
const r = await geminiFetch(base, cle, `models/${config.FILE_SEARCH_MODEL}:generateContent`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    systemInstruction: { parts: [{ text: "Cherche dans la documentation RH les passages qui répondent à la question. Cite les fichiers." }] },
    contents: [{ role: "user", parts: [{ text: `Date du jour : ${values.date}\n\nQuestion : ${question}` }] }],
    tools: [{ fileSearch: { fileSearchStoreNames: [store.id], topK: k, ...(filtre && { metadataFilter: filtre }) } }],
    generationConfig: { temperature: 0, maxOutputTokens: 256 },
  }),
}).then((rep) => rep.json() as Promise<ReponseGemini>);
const resultat = lireReponseGemini(r);
console.log(`${resultat.passages.length} passage(s) pour « ${question} »${filtre ? ` (en vigueur le ${values.date})` : " (sans filtre)"}\n`);
for (const [i, p] of resultat.passages.entries()) {
  console.log(`${String(i + 1).padStart(2)}. ${p.document.padEnd(20)} ${p.texte.replace(/\s+/g, " ").slice(0, 110)}…`);
}
console.log(`\nHorodatage de la fin « jamais remplacé » : ${SANS_FIN}`);
