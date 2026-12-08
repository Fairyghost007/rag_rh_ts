// Vérifie la configuration avant de travailler : clés présentes, modèles accessibles.
// Lancement : npm run verifier. Le script n'affiche jamais la valeur d'une clé.
import Groq from "groq-sdk";
import { config } from "../config.ts";
import { pool } from "../db.ts";

async function verifier(nom: string, test: () => Promise<string>) {
  try {
    console.log(`OK     ${nom} : ${await test()}`);
  } catch (erreur) {
    console.log(`ÉCHEC  ${nom} : ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    process.exitCode = 1;
  }
}

// Calcule le vecteur d'un court texte avec le fournisseur d'embeddings configuré
async function vecteurDeTest(): Promise<number[]> {
  // Jina et Voyage s'appellent tous les deux en HTTP, avec un corps presque identique
  const jina = config.EMBEDDING_PROVIDER === "jina";
  const url = jina
    ? "https://api.jina.ai/v1/embeddings"
    : "https://api.voyageai.com/v1/embeddings";
  const cle = jina ? config.JINA_API_KEY : config.VOYAGE_API_KEY;

  const reponse = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: config.EMBEDDING_MODEL, input: ["test"] }),
  });
  if (!reponse.ok) throw new Error(`HTTP ${reponse.status} : ${await reponse.text()}`);
  const donnees = (await reponse.json()) as { data: { embedding: number[] }[] };
  return donnees.data[0].embedding;
}

const presence = (cle?: string) => (cle ? "présente" : "absente");
console.log(`Génération : ${config.LLM_PROVIDER}, modèle ${config.LLM_MODEL}`);
console.log(`Embeddings : ${config.EMBEDDING_PROVIDER}, modèle ${config.EMBEDDING_MODEL}`);
console.log(
  `Clés       : Groq ${presence(config.GROQ_API_KEY)}, ` +
    `Jina ${presence(config.JINA_API_KEY)}, Voyage ${presence(config.VOYAGE_API_KEY)}\n`,
);

// 1. Le modèle qui rédige les réponses existe-t-il, et la clé y donne-t-elle accès ?
// On cherche dans la liste : certains identifiants Groq contiennent une barre oblique.
await verifier("modèle de génération", async () => {
  const { data } = await new Groq().models.list();
  const modele = data.find((m) => m.id === config.LLM_MODEL);
  if (!modele) {
    const disponibles = data.map((m) => m.id).sort().join(", ");
    throw new Error(`${config.LLM_MODEL} introuvable. Modèles disponibles : ${disponibles}`);
  }
  return modele.id;
});

// 2. Le modèle d'embedding répond-il ?
await verifier("modèle d'embedding", async () => `${(await vecteurDeTest()).length} dimensions`);

// 3. La base répond-elle, et l'extension vector y est-elle active ?
await verifier("base de données", async () => {
  const { rows } = await pool
    .query<{ pg: string; vector: string | null }>(
      "SELECT current_setting('server_version') AS pg, (SELECT extversion FROM pg_extension WHERE extname = 'vector') AS vector",
    )
    .catch((erreur: NodeJS.ErrnoException) => {
      throw new Error(`${erreur.message || erreur.code} (la base est-elle lancée ? npm run db:up)`);
    });
  if (!rows[0].vector) throw new Error("extension vector absente de la base");
  return `PostgreSQL ${rows[0].pg}, pgvector ${rows[0].vector}`;
});
await pool.end();