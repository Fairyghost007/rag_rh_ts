// Le pipeline de Rhéa réécrit avec LangChain.js : un magasin pgvector sur la base de Rhéa, telle quelle,
// sans rien revectoriser ; un retriever ; un prompt ; le modèle Groq de .env ; le tout enchaîné en une chaîne (LCEL).
// Pas d'Anthropic ni d'OpenAI ici : ChatOpenAI pointe sur l'API compatible OpenAI de Groq.
import { Document } from "@langchain/core/documents";
import { Embeddings } from "@langchain/core/embeddings";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { AIMessage } from "@langchain/core/messages";
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { BaseRetriever } from "@langchain/core/retrievers";
import { RunnablePassthrough, RunnableSequence, type Runnable } from "@langchain/core/runnables";
import { ChatOpenAI } from "@langchain/openai";
import { PGVectorStore } from "@langchain/pgvector";
import type pg from "pg";
import { config } from "../config.ts";
import { vectoriser } from "../embeddings/fournisseurs.ts";
import { baliser, CITER } from "../generation/prompt.ts";
import type { Usage } from "../llm.ts";
import { trouverPassages } from "../recherche/passages.ts";
import type { Resultat } from "../recherche/vectorielle.ts";

// 1. Les embeddings de Rhéa, vus par LangChain : le même modèle et les mêmes réglages que ceux qui ont rempli la base
export class EmbeddingsRhea extends Embeddings {
  constructor() {
    super({});
  }
  embedDocuments(textes: string[]) {
    return vectoriser(textes, "document");
  }
  async embedQuery(texte: string) {
    const [vecteur] = await vectoriser([texte], "requete");
    return vecteur;
  }
}

// 2. Une vue lit la table chunks sans rien copier. Les dates deviennent des entiers AAAAMMJJ, les fins absentes 99991231
export const VUE = `
  CREATE OR REPLACE VIEW chunks_langchain AS
  SELECT id, texte, embedding,
         jsonb_build_object(
           'document', document, 'titres', titres, 'type', type, 'acces', acces,
           'debut', to_char(date_effet, 'YYYYMMDD')::int,
           'fin', coalesce(to_char(date_fin, 'YYYYMMDD')::int, 99991231)
         ) AS metadata
  FROM chunks`;

export async function creerMagasin(pool: pg.Pool): Promise<PGVectorStore> {
  await pool.query(VUE);
  return new PGVectorStore(new EmbeddingsRhea(), {
    pool,
    tableName: "chunks_langchain",
    skipInitializationCheck: true,
    columns: { idColumnName: "id", vectorColumnName: "embedding", contentColumnName: "texte", metadataColumnName: "metadata" },
    distanceStrategy: "cosine",
  });
}

export function filtreLangChain(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Date attendue au format AAAA-MM-JJ, reçu : ${date}`);
  const jour = Number(date.replaceAll("-", ""));
  return { acces: "tous", debut: { lte: jour }, fin: { gt: jour } };
}

// 3. Le modèle Groq de .env, par l'API compatible OpenAI de LangChain
export function modeleLangChain(): BaseChatModel {
  return new ChatOpenAI({
    model: config.LLM_MODEL,
    temperature: 0,
    maxTokens: 4096,
    maxRetries: 0,
    apiKey: config.GROQ_API_KEY,
    configuration: { baseURL: process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1" },
    modelKwargs: { ...(config.LLM_MODEL.includes("gpt-oss") && { reasoning_effort: "low" }) },
  });
}

// 4. Brancher notre recherche complète dans LangChain, si on veut la comparer au magasin pgvector seul
export class RetrieverRhea extends BaseRetriever {
  lc_namespace = ["rhea", "retrievers"];
  pool: pg.Pool;
  k: number;
  date: string;
  constructor(pool: pg.Pool, k: number, date: string) {
    super();
    this.pool = pool;
    this.k = k;
    this.date = date;
  }
  async _getRelevantDocuments(question: string): Promise<Document[]> {
    const resultats = await trouverPassages(this.pool, question, this.k, "salarie", this.date);
    return resultats.map(versDocument);
  }
}

export const versDocument = (r: Resultat) =>
  new Document({ id: r.id, pageContent: r.texte, metadata: { document: r.document, titres: r.titres, score: r.score } });
export const versResultat = (d: Document): Resultat => ({
  id: String(d.id),
  document: String(d.metadata.document),
  titres: (d.metadata.titres as string[]) ?? [],
  texte: d.pageContent,
  score: Number(d.metadata.score ?? 0),
});

const baliserDocument = (d: Document, i: number) => baliser(versResultat(d), i + 1);

const PROMPT = ChatPromptTemplate.fromMessages([
  ["system", "{systeme}"],
  ["human", "{consigne}\n\n<passages>\n{passages}\n</passages>\n\nDate du jour : {date}\n\nQuestion : {question}"],
]);

export type Entree = { question: string; date: string };
export type Sortie = Entree & { documents: Document[]; message: AIMessage };

// 5. La chaîne : chercher, puis remplir le prompt avec les passages, puis appeler Groq
export function creerChaine(chercher: (entree: Entree) => Promise<Document[]>, modele: BaseChatModel, systeme: string): Runnable<Entree, Sortie> {
  return RunnablePassthrough.assign<Entree, { documents: Document[] }>({ documents: chercher }).assign({
    message: RunnableSequence.from([
      (e: Entree & { documents: Document[] }) => ({
        systeme,
        consigne: CITER,
        passages: e.documents.map(baliserDocument).join("\n\n"),
        date: e.date,
        question: e.question,
      }),
      PROMPT,
      modele,
    ]),
  });
}

export function lireMessage(message: AIMessage): { texte: string; usage: Usage } {
  const u = message.usage_metadata;
  return {
    texte: message.text,
    usage: { entree: u?.input_tokens ?? 0, enCache: u?.input_token_details?.cache_read ?? 0, sortie: u?.output_tokens ?? 0 },
  };
}
