// Le générateur Groq : il reçoit le prompt augmenté et rend la réponse de Rhéa, avec les tokens consommés.
// json : la réponse est demandée en JSON, au format de structure.ts
import Groq from "groq-sdk";
import { config } from "../config.ts";
import { repondreAvecGroq, streamerAvecGroq } from "./groq.ts";
import type { PromptAugmente } from "./prompt.ts";
import type { DemandeJson } from "./structure.ts";

export type Citation = { numero: number; texteCite: string }; // le numéro du passage cité, et le texte qu'il en cite
export type Generation = { texte: string; usage: import("../llm.ts").Usage; citations?: Citation[] };

// En flux : la réponse arrive en morceaux, puis une fin avec les tokens consommés
export type Morceau =
  | { type: "texte"; texte: string }
  | { type: "citation"; citation: Citation }
  | { type: "fin"; usage: import("../llm.ts").Usage };
export type Generateur = (prompt: PromptAugmente, json?: DemandeJson) => Promise<Generation>;
export type GenerateurEnFlux = (prompt: PromptAugmente, signal?: AbortSignal) => AsyncGenerator<Morceau>;

// Les modèles gpt-oss réfléchissent avant de répondre ; un effort faible suffit pour quelques phrases
const effort = (): "low" | undefined => (config.LLM_MODEL.includes("gpt-oss") ? "low" : undefined);

export function creerGenerateur(): Generateur {
  const client = new Groq({ apiKey: config.GROQ_API_KEY });
  return (prompt, json) => repondreAvecGroq(client, config.LLM_MODEL, prompt, json, effort());
}

export function creerGenerateurEnFlux(): GenerateurEnFlux {
  const client = new Groq({ apiKey: config.GROQ_API_KEY });
  return (prompt, signal) => streamerAvecGroq(client, config.LLM_MODEL, prompt, signal, effort());
}
