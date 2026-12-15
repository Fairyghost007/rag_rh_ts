// Essai des trois mesures sur de vrais embeddings : produit scalaire, cosinus et distance.
// Lancement : npm run similarite
import { config } from "../config.ts";
import { cosinus, distance, norme, normaliser, produitScalaire } from "../embeddings/similarite.ts";

// Voyage ne renvoie que des vecteurs déjà normalisés : seul Jina permet de demander les vecteurs bruts
if (config.EMBEDDING_PROVIDER !== "jina") {
  console.error("Cet essai demande des vecteurs bruts, que seul Jina permet : passez EMBEDDING_PROVIDER à jina.");
  process.exit(1);
}

const question = "Combien de jours de télétravail ai-je par semaine ?";
const passages = [
  "Depuis le 1er mars 2026, vous pouvez télétravailler jusqu'à trois jours par semaine, sur accord de votre manager.",
  "Chaque équipe fixe avec son manager au moins un jour de présence commun par semaine.",
  "Un salarié à temps plein acquiert 25 jours ouvrés de congés payés par an.",
  "Le plafond d'un repas avec un client est de 45 € par personne à Paris.",
];

// Vecteurs bruts : normalized: false demande à Jina de NE PAS normaliser, pour voir leur longueur
async function vectoriserBruts(textes: string[], task: "retrieval.passage" | "retrieval.query"): Promise<number[][]> {
  const res = await fetch("https://api.jina.ai/v1/embeddings", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.JINA_API_KEY}` },
    body: JSON.stringify({ model: config.EMBEDDING_MODEL, task, normalized: false, input: textes }),
  });
  if (!res.ok) throw new Error(`Jina ${res.status} : ${await res.text()}`);
  const json = (await res.json()) as { data: { embedding: number[] }[] };
  return json.data.map((d) => d.embedding);
}

const [q] = await vectoriserBruts([question], "retrieval.query");
const vecteurs = await vectoriserBruts(passages, "retrieval.passage");

function afficher(titre: string, requete: number[], candidats: number[][]) {
  console.log(`\n${titre} (norme de la question : ${norme(requete).toFixed(3)})`);
  console.log("  produit   cosinus   distance   norme   passage");
  candidats.forEach((v, i) => {
    const colonnes = [produitScalaire(requete, v), cosinus(requete, v), distance(requete, v), norme(v)];
    console.log("  " + colonnes.map((x) => x.toFixed(3).padStart(7)).join("   ") + "   " + passages[i].slice(0, 45) + "…");
  });
}

afficher("Vecteurs bruts", q, vecteurs);
afficher("Vecteurs normalisés", normaliser(q), vecteurs.map(normaliser));