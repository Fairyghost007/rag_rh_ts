// Calculer des embeddings avec le fournisseur choisi dans .env : Jina ou Voyage.
// Le reste du projet appelle seulement vectoriser(textes, usage), sans savoir quel fournisseur répond.
import { config, type Config } from "../config.ts";
import { apercu, etape, pluriel } from "../trace/trace.ts";
import { avecReprises, parLots } from "./lots.ts";
import { normaliser } from "./similarite.ts";

// La question d'un salarié (requête) ou un passage du corpus (document) : certains modèles les encodent différemment
export type Usage = "requete" | "document";
export type Embedder = (textes: string[], usage: Usage) => Promise<number[][]>;
export type Reglages = Pick<
  Config,
  "EMBEDDING_PROVIDER" | "EMBEDDING_MODEL" | "JINA_API_KEY" | "VOYAGE_API_KEY"
>;

const TAILLE_LOT = 32; // textes envoyés par appel

// Envoie une requête POST à une API d'embeddings et rend un vecteur par texte
async function postEmbeddings(nom: string, url: string, cle: string | undefined, corps: object): Promise<number[][]> {
  const reponse = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
    body: JSON.stringify(corps), // une valeur undefined est omise du JSON
  });
  if (!reponse.ok) {
    // on garde le statut HTTP sur l'erreur : avecReprises s'en sert pour décider d'un nouvel essai
    throw Object.assign(new Error(`${nom} : HTTP ${reponse.status} ${await reponse.text()}`), { status: reponse.status });
  }
  const { data } = (await reponse.json()) as { data: { embedding: number[] }[] };
  return data.map((d) => d.embedding);
}

// Jina : le paramètre task indique au modèle s'il encode une requête ou un passage.
// Il est propre à jina-embeddings-v3 : les anciens modèles (v2, par exemple) ne le connaissent pas.
function appelJina(r: Reglages): Embedder {
  const asymetrique = /v3/.test(r.EMBEDDING_MODEL);
  return (textes, usage) =>
    postEmbeddings("Jina", "https://api.jina.ai/v1/embeddings", r.JINA_API_KEY, {
      model: r.EMBEDDING_MODEL,
      task: asymetrique ? (usage === "requete" ? "retrieval.query" : "retrieval.passage") : undefined,
      input: textes,
    });
}

// Voyage : input_type indique au modèle s'il encode une requête ou un document
function appelVoyage(r: Reglages): Embedder {
  return (textes, usage) =>
    postEmbeddings("Voyage", "https://api.voyageai.com/v1/embeddings", r.VOYAGE_API_KEY, {
      model: r.EMBEDDING_MODEL,
      input: textes,
      input_type: usage === "requete" ? "query" : "document",
    });
}

const APPELS = { jina: appelJina, voyage: appelVoyage };

export function creerEmbedder(reglages: Reglages = config): Embedder {
  const appel = APPELS[reglages.EMBEDDING_PROVIDER](reglages);
  const modele = { fournisseur: reglages.EMBEDDING_PROVIDER, modele: reglages.EMBEDDING_MODEL };
  return (textes, usage) =>
    etape("embedding", usage === "requete" ? "Vecteur de la requête" : "Vecteurs des documents", async () => {
      // Jina et Voyage sont des API distantes : chaque lot est relancé après une erreur passagère
      const vecteurs = await parLots(textes, TAILLE_LOT, (lot) => avecReprises(() => appel(lot, usage)));
      return vecteurs.map(normaliser);
    }, (vecteurs) => ({
      resume: `${pluriel(vecteurs.length, "vecteur")} de ${vecteurs[0]?.length ?? 0} dimensions`,
      modele,
      details: { textes: textes.map((t) => apercu(t, 300)), dimensions: vecteurs[0]?.length ?? 0 },
    }));
}

// L'embedder configuré dans .env, celui qu'utilise tout le projet
export const vectoriser = creerEmbedder();

// Le nom complet du modèle configuré : deux noms différents donnent des vecteurs qui ne se comparent pas
export const nomDuModele = (r: Reglages = config) => [r.EMBEDDING_PROVIDER, r.EMBEDDING_MODEL].join(" ");