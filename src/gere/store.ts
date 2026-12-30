// Le RAG géré : ce qu'on confie à Gemini File Search et la manière de filtrer les versions en vigueur.
// Les attributs sont des paires clé/valeur texte (customMetadata) attachées à chaque fichier ; les dates deviennent
// des entiers AAAAMMJJ pour pouvoir être comparées dans le filtre métadonnées de Gemini.
import { readFile, writeFile } from "node:fs/promises";
import type { Document } from "../ingestion/document.ts";

export const FICHIER_STORE = "donnees/store-gemini.json"; // écrit par npm run store:creer

// Le store créé : son identifiant Gemini (fileSearchStores/…) et, pour chaque document, le nom du fichier importé
export type Store = { id: string; nom: string; date: string; fichiers: Record<string, string> };

export async function lireStore(): Promise<Store> {
  try {
    return JSON.parse(await readFile(FICHIER_STORE, "utf8")) as Store;
  } catch {
    throw new Error(`${FICHIER_STORE} introuvable : créez d'abord le store avec npm run store:creer`);
  }
}

export const ecrireStore = (store: Store) => writeFile(FICHIER_STORE, `${JSON.stringify(store, null, 2)}\n`);

export const formatDate = (date: string) => (date.match(/^\d{4}-\d{2}-\d{2}$/) ? Number(date.replaceAll("-", "")) : 0);
export const SANS_FIN = 99991231; // un document toujours en vigueur reçoit une fin lointaine

export type Attributs = Record<string, string>;

// Les attributs d'un fichier : les métadonnées du document qui serviront à filtrer. fin : date d'effet du texte
// qui le remplace, calculée comme pour la base (dateDeFin, src/stockage/chunks.ts)
export function attributsDe(document: Document, dateFin: string | null): Attributs {
  return {
    document: document.id,
    type: document.metadonnees.type,
    debut: String(formatDate(document.metadonnees.date_effet)),
    fin: String(dateFin ? formatDate(dateFin) : SANS_FIN),
  };
}

// Gemini attend une liste de paires {key, stringValue|numericValue}, pas un objet JSON plat.
// debut et fin sont des entiers AAAAMMJJ (comparaisons numériques), document et type des chaînes
export function metadonneesGemini(attributs: Attributs): { key: string; stringValue?: string; numericValue?: number }[] {
  return Object.entries(attributs).map(([key, valeur]) =>
    key === "debut" || key === "fin"
      ? { key, numericValue: Number(valeur) }
      : { key, stringValue: valeur },
  );
}

// Un filtre métadonnées Gemini (syntaxe AIP-160) : « debut <= date ET fin > date », et optionnellement un type
export function filtreEnVigueur(date: string, types: string[] = []): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Date attendue au format AAAA-MM-JJ, reçu : ${date}`);
  const jour = String(formatDate(date));
  const parties = [`debut <= ${jour}`, `fin > ${jour}`];
  if (types.length > 0) parties.push(`(type = ${types.map((t) => `"${t}"`).join(" OR type = ")})`);
  return parties.map((p) => `(${p})`).join(" AND ");
}
