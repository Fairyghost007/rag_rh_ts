// Effacer un document de Rhéa : l'inscrire au registre des effacements, le retirer des fichiers dérivés et de la base,
// puis dire où il en reste des copies que cette commande n'atteint pas.
// Lancement : npm run effacer -- TK-2026-0066 [--motif "demande d'effacement"] [--date 2026-10-13]
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { DOSSIER_TEXTES } from "../agent/fichiers.ts";
import { pool } from "../db.ts";
import { aujourdhui } from "../recherche/passages.ts";
import { effacerDeLaBase, inscrire, retirerDuJsonl } from "../rgpd/effacements.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { motif: { type: "string", default: "demande d'effacement (article 17 du RGPD)" }, date: { type: "string", default: aujourdhui() } },
});
const id = positionals[0];
if (!id || !/^[A-Z0-9-]+$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(values.date)) {
  console.error("Attendu : l'identifiant d'un document, par exemple npm run effacer -- TK-2026-0066 [--date AAAA-MM-JJ]");
  process.exit(1);
}

// 1. Le registre d'abord : si la suite échoue, la prochaine ingestion écartera quand même le document
const nouveau = await inscrire({ id, date: values.date, motif: values.motif });
console.log(`Registre : ${id} ${nouveau ? "inscrit" : "déjà inscrit"} dans effacements.json`);

// 2. Les fichiers dérivés : les documents, les chunks, et l'export en Markdown
const lignes = (await readFile("donnees/documents.jsonl", "utf8").catch(() => "")).split("\n").filter(Boolean);
const acces = lignes.map((l) => JSON.parse(l) as { id: string; metadonnees: { acces: string } }).find((d) => d.id === id)?.metadonnees.acces;
const documents = await retirerDuJsonl("donnees/documents.jsonl", id);
const chunks = await retirerDuJsonl("donnees/chunks.jsonl", id);
const exporte = await rm(join(DOSSIER_TEXTES, `${id}.md`)).then(() => true, () => false);
console.log(`Fichiers : ${documents} document et ${chunks} chunk(s) retirés de donnees/ ; export Markdown ${exporte ? "supprimé" : "absent"}`);

// 3. La base : les chunks, puis VACUUM FULL, qui réécrit la table sans l'ancienne version restée sur le disque,
// et ANALYZE, qui refait les statistiques de l'optimiseur, où l'identifiant peut aussi subsister
let supprimes: string[] = [];
try {
  supprimes = await effacerDeLaBase(pool, id);
  await pool.query("VACUUM (FULL, ANALYZE) chunks");
  console.log(`Base : ${supprimes.length} chunk(s) supprimé(s)${supprimes.length ? ` (${supprimes.join(", ")})` : ""}, puis VACUUM FULL et ANALYZE`);
} finally {
  await pool.end();
}
if (nouveau && documents + chunks + supprimes.length === 0) {
  console.log(`Aucune copie de ${id} trouvée : vérifiez l'identifiant ; s'il est faux, retirez sa ligne de effacements.json`);
}

// 4. Les copies hors de portée de cette commande : on les cherche, on les compte, on les signale
const mentions = async (dossier: string) => {
  const trouves: string[] = [];
  for (const nom of await readdir(dossier, { withFileTypes: true }).then((e) => e.filter((x) => x.isFile()).map((x) => x.name)).catch(() => [] as string[])) {
    const n = (await readFile(join(dossier, nom), "utf8")).split(id).length - 1;
    if (n > 0) trouves.push(`${nom} (${n})`);
  }
  return trouves;
};
const journal = await mentions("journal");
const traces = await mentions("eval/traces");
const store = await readFile("donnees/store-gemini.json", "utf8").then(() => true, () => false);
const pourLeStore =
  acces === "tous"
    ? store
      ? "npm run store:supprimer, puis store:creer (le store ne contient que les documents ouverts à tous)"
      : "aucun store Gemini créé"
    : acces !== undefined
      ? "rien à faire, le store ne reçoit que les documents ouverts à tous"
      : store
        ? "accès inconnu (le document n'est plus dans donnees/documents.jsonl) : recréez le store si besoin"
        : "aucun store Gemini créé";
console.log("\nÀ effacer ailleurs :");
console.log(" la source : l'outil d'origine (ici, corpus/tickets/tickets.json) ; tant qu'il contient le document, relancez npm run effacer après l'avoir purgé");
console.log(` le journal de l'agent : ${journal.length ? journal.join(", ") : "aucune mention"}`);
console.log(` les traces d'évaluation : ${traces.length ? traces.join(", ") : "aucune mention"}`);
console.log(` le store Gemini : ${pourLeStore}`);
console.log(" les sauvegardes de la base : le document y reste jusqu'à leur rotation");
