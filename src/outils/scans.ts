// Transcrire les documents scannés de corpus/scans avec l'OCR local Tesseract : pour chaque image (.jpg, .png), une
// transcription Markdown à côté (même nom, .md), avec les métadonnées du fichier YAML voisin. Une image déjà transcrite
// et inchangée (même empreinte) n'est pas relue par l'OCR. Ensuite : relire chaque transcription, passer relue à true,
// puis relancer l'ingestion (npm run ingest, decouper, indexer).
// Lancement : npm run scans [-- --forcer]
import { readdir, readFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";
import { lireYamlVoisin } from "../ingestion/metadonnees.ts";
import { aujourdhui } from "../recherche/passages.ts";
import { lireImage, modeleVision } from "../vision/regarder.ts";
import { empreinteImage, empreinteTranscrite, fichierTranscription } from "../vision/transcrire.ts";

const { values } = parseArgs({ options: { forcer: { type: "boolean", default: false } } });
const DOSSIER = "corpus/scans";

for (const nom of (await readdir(DOSSIER)).sort()) {
  if (![".jpg", ".jpeg", ".png"].includes(extname(nom).toLowerCase())) continue;
  const chemin = join(DOSSIER, nom);
  const cible = chemin.replace(/\.(jpe?g|png)$/i, ".md");
  const image = await readFile(chemin);
  const empreinte = empreinteImage(image);
  const existante = await readFile(cible, "utf8").catch(() => null);
  if (!values.forcer && existante && empreinteTranscrite(existante) === empreinte) {
    console.log(`${chemin} : déjà transcrite, image inchangée (${cible})`);
    continue;
  }
  const metadonnees = (await lireYamlVoisin(chemin)) as Record<string, unknown>; // avant l'OCR : sans YAML, on s'arrête tout de suite
  const debut = performance.now();
  // Tesseract rend du texte brut, pas du Markdown : on met en forme le titre et les paragraphes sans rien inventer
  const brut = await lireImage(image);
  const texte = [`# ${String(metadonnees.titre ?? nom)}`, brut.replace(/\n{3,}/g, "\n\n")].filter(Boolean).join("\n\n");
  const infos = { image: chemin, empreinte, modele: modeleVision(), date: aujourdhui() };
  await writeFile(cible, fichierTranscription(metadonnees, infos, texte));
  console.log(`${chemin} → ${cible} (${((performance.now() - debut) / 1000).toFixed(1)} s), À RELIRE avant l'ingestion :\n`);
  console.log(texte.trim().replace(/^/gm, "  "));
}
