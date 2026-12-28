// Paires de phrases : ce que l'embedding rapproche, et ce qu'il distingue mal.
// Lancement : npm run paires
// Adaptation : le cours utilise le modèle local (Transformers.js). Ici, les vecteurs viennent de l'API de .env
// (Jina) : les deux phrases d'une paire sont encodées avec le même usage « document » pour rester comparables.
import { vectoriser } from "../embeddings/fournisseurs.ts";
import { produitScalaire } from "../embeddings/similarite.ts";

// Chaque paire : ce qui change d'une phrase à l'autre, puis les deux phrases
const PAIRES: [string, string, string][] = [
  ["un nombre", "Vous pouvez télétravailler deux jours par semaine.", "Vous pouvez télétravailler trois jours par semaine."],
  ["une négation", "J'ai droit au télétravail.", "Je n'ai pas droit au télétravail."],
  ["un code", "Remplissez le formulaire NDF-03.", "Remplissez le formulaire NDF-07."],
  ["une négation", "Le télétravail depuis l'étranger est autorisé.", "Le télétravail depuis l'étranger n'est pas autorisé."],
  ["autres mots", "Puis-je travailler de chez moi ?", "Combien de jours de télétravail ai-je par semaine ?"],
  ["autres mots", "Je pars en vacances trois semaines cet été.", "Avec quel délai dois-je demander mes congés ?"],
];

// Comparer deux phrases est une tâche symétrique : même usage des deux côtés
const phrases = PAIRES.flatMap(([, a, b]) => [a, b]);
const vecteurs = await vectoriser(phrases, "document");

// Des vecteurs de longueur 1 : leur produit scalaire est leur similarité cosinus
const lignes = PAIRES.map(([change, a, b], i) => ({
  change,
  a,
  b,
  score: produitScalaire(vecteurs[2 * i], vecteurs[2 * i + 1]),
}));
for (const { score, change, a, b } of lignes.sort((x, y) => y.score - x.score)) {
  console.log(`${score.toFixed(3)}  ${change.padEnd(14)}${a}\n${" ".repeat(21)}${b}`);
}
