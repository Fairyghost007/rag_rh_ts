// La minimisation : n'indexer que ce qui sert à répondre. Un numéro de téléphone, une adresse électronique, un IBAN,
// un numéro de sécurité sociale ou le nom d'un collègue n'expliquent aucune règle RH : masqués avant le découpage,
// ils n'entrent dans aucun passage ni dans aucun vecteur. Ce qui reste (une maladie, une situation familiale) est gardé,
// et seul le service RH lit les tickets (droits.ts). Un ticket masqué reste une donnée personnelle pour Kalyo, qui
// garde l'original et l'annuaire : c'est une pseudonymisation, pas une anonymisation.
import { readFile } from "node:fs/promises";

// Les motifs, du plus long au plus court : un IBAN contient des suites de chiffres qui ne doivent pas être pris pour un téléphone
export const MASQUES: [nom: string, motif: RegExp, remplacement: string][] = [
  ["IBAN", /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, "[IBAN]"],
  ["sécurité sociale", /\b[12] ?\d{2} ?(?:0[1-9]|1[0-2]) ?(?:\d{2}|2[AB]) ?\d{3} ?\d{3} ?\d{2}\b/g, "[n° de sécurité sociale]"],
  // Pas le mot de passe d'une chaîne de connexion (postgres://utilisateur:motdepasse@hôte), qui serait sinon masqué avant
  // d'être reconnu comme un secret (secrets.ts), et jamais révoqué
  ["adresse électronique", /(?<!:\/\/[^\s:/@[]*:(?!\d+[/?#])[^\s@]*)[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[adresse électronique]"],
  ["téléphone", /(?:\+33 ?|\b0)\d(?:[ .]?\d{2}){4}\b/g, "[téléphone]"],
];

// Les noms complets des salariés, lus dans l'annuaire (corpus/soldes/soldes.sql). Un prénom seul reste.
export async function lireAnnuaire(chemin = "corpus/soldes/soldes.sql"): Promise<string[]> {
  let sql: string;
  try {
    sql = await readFile(chemin, "utf8");
  } catch (erreur) {
    if ((erreur as NodeJS.ErrnoException).code === "ENOENT") return []; // petit corpus de test sans annuaire
    throw erreur;
  }
  return [...sql.matchAll(/\('K\d{4}', '((?:[^']|'')+)', '((?:[^']|'')+)'/g)].map((m) => `${m[1].replaceAll("''", "'")} ${m[2].replaceAll("''", "'")}`);
}

const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Le texte masqué, et le nombre de masques posés par catégorie (pour le bilan d'ingestion)
export function masquer(texte: string, noms: string[] = []): { texte: string; masques: Record<string, number> } {
  const masques: Record<string, number> = {};
  const compter = (nom: string) => (masques[nom] = (masques[nom] ?? 0) + 1);
  let resultat = texte;
  for (const [nom, motif, remplacement] of MASQUES) resultat = resultat.replace(motif, () => (compter(nom), remplacement));
  if (noms.length > 0) {
    const tous = new RegExp(
      `(?<!\\p{L})(?:${[...noms].sort((a, b) => b.length - a.length).map(echapper).join("|")})(?!\\p{L})`,
      "gu",
    );
    resultat = resultat.replace(tous, () => (compter("nom"), "[nom]"));
  }
  return { texte: resultat, masques };
}
