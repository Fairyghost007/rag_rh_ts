// Où partent les questions et les passages, brique par brique. Il suffit d'une seule brique en ligne pour que
// des données fictives de Kalyo sortent de cette machine : on les passe toutes en revue.
import type { Config } from "../config.ts";

export type Destination = { brique: string; ou: string; locale: boolean };

const SERVEURS: Record<string, string> = {
  groq: "les serveurs de Groq",
  jina: "les serveurs de Jina",
  voyage: "les serveurs de Voyage",
};

function hoteLocal(url: string): boolean {
  const hote = new URL(url).hostname;
  return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hote);
}

export function destinations(c: Config): Destination[] {
  const llm = (brique: string, modele: string): Destination => ({
    brique,
    ou: `${SERVEURS[c.LLM_PROVIDER] ?? c.LLM_PROVIDER} (${modele})`,
    locale: false,
  });
  const embeddings: Destination = {
    brique: "embeddings",
    ou: `${SERVEURS[c.EMBEDDING_PROVIDER] ?? c.EMBEDDING_PROVIDER} (${c.EMBEDDING_MODEL})`,
    locale: false,
  };
  const base: Destination = {
    brique: "base de données",
    ou: hoteLocal(c.DATABASE_URL.replace(/^postgres(ql)?:/, "http:")) ? "cette machine (PostgreSQL)" : "un serveur PostgreSQL distant",
    locale: hoteLocal(c.DATABASE_URL.replace(/^postgres(ql)?:/, "http:")),
  };
  return [
    llm("génération", c.LLM_MODEL),
    llm("juge d'évaluation", c.JUGE_MODEL || c.LLM_MODEL),
    embeddings,
    { brique: "reclassement", ou: `${SERVEURS[c.LLM_PROVIDER] ?? c.LLM_PROVIDER} (${c.LLM_MODEL})`, locale: false },
    { brique: "OCR (Tesseract)", ou: "cette machine (Tesseract, langue fra)", locale: true },
    ...(c.GEMINI_API_KEY
      ? [{ brique: "file_search (npm run store:…)", ou: `les serveurs de Google (${c.FILE_SEARCH_MODEL})`, locale: false }]
      : []),
    base,
  ];
}
