// Confier la documentation de Kalyo au RAG géré de Gemini File Search : créer un store, y importer le texte de chaque
// document ouvert à tous (donnees/textes, écrit par npm run textes) avec ses attributs, puis attendre l'indexation.
// Lancement : npm run store:creer (nécessite GEMINI_API_KEY, palier gratuit Google AI Studio)
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DOSSIER_TEXTES } from "../agent/fichiers.ts";
import { lireDocuments } from "../decoupage/corpus.ts";
import { clientGemini, geminiFetch } from "../gere/client.ts";
import { attributsDe, ecrireStore, FICHIER_STORE, metadonneesGemini, type Store } from "../gere/store.ts";
import { aujourdhui } from "../recherche/passages.ts";
import { dateDeFin } from "../stockage/chunks.ts";

const { cle, base } = clientGemini();
const documents = await lireDocuments();
const parId = new Map(documents.map((d) => [d.id, d]));
const ouverts = documents.filter((d) => d.metadonnees.acces === "tous"); // comme Rhéa : ni managers, ni RH, ni tickets

const cree = await geminiFetch(base, cle, "fileSearchStores", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ displayName: "rhea-kalyo" }),
}).then((r) => r.json() as Promise<{ name: string; displayName?: string }>);
console.log(`Store Gemini ${cree.name} créé`);
const store: Store = { id: cree.name, nom: cree.displayName ?? "rhea-kalyo", date: aujourdhui(), fichiers: {} };
await ecrireStore(store); // écrit tout de suite, pour permettre un nettoyage même si une étape échoue

async function attendreOperation(operation: string) {
  for (let i = 0; i < 60; i++) {
    const op = await geminiFetch(base, cle, operation).then((r) => r.json() as Promise<{ done?: boolean; error?: { message?: string } }>);
    if (op.done) {
      if (op.error) throw new Error(op.error.message ?? "échec de l'indexation Gemini");
      return;
    }
    await new Promise((resoudre) => setTimeout(resoudre, 1000));
  }
  throw new Error(`Indexation Gemini trop lente : ${operation}`);
}

let echecs = 0;
for (const d of ouverts) {
  const attributs = attributsDe(d, dateDeFin(d, parId));
  const contenu = await readFile(join(DOSSIER_TEXTES, `${d.id}.md`), "utf8");
  const limite = "----rhea-gemini";
  const partie = [
    `--${limite}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify({ file: { displayName: `${d.id}.md` } }),
    `--${limite}`,
    "Content-Type: text/markdown; charset=UTF-8",
    "",
    contenu,
    `--${limite}--`,
    "",
  ].join("\n");
  const fichier = await geminiFetch(base, cle, "upload/v1beta/files?uploadType=multipart", {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${limite}` },
    body: partie,
  }).then((r) => r.json() as Promise<{ file?: { name?: string } }>);
  if (!fichier.file?.name) {
    echecs++;
    console.log(`${d.id.padEnd(20)} ÉCHEC du téléversement`);
    continue;
  }
  store.fichiers[d.id] = fichier.file.name;
  await ecrireStore(store);
  const importation = await geminiFetch(base, cle, `${cree.name}:importFile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: fichier.file.name, customMetadata: metadonneesGemini(attributs) }),
  }).then((r) => r.json() as Promise<{ name?: string }>);
  if (importation.name) await attendreOperation(importation.name);
  console.log(`${d.id.padEnd(20)} indexé (${attributs.debut} → ${attributs.fin})`);
}
console.log(`\n${ouverts.length - echecs} fichiers indexés sur ${ouverts.length} ; identifiants dans ${FICHIER_STORE}`);
