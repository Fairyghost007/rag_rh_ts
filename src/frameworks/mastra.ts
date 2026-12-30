// L'agent de Rhéa confié à Mastra : Mastra fournit la boucle (appels d'outils, tours, arrêt), à la place de
// src/agent/boucle.ts ; on lui donne nos outils tels quels, le prompt de l'agent et le modèle Groq de .env
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { Agent } from "@mastra/core/agent";
import { createTool } from "@mastra/core/tools";
import type { Contexte, Outil } from "../agent/outil.ts";
import { config } from "../config.ts";

export const versMastra = (outil: Outil, contexte: Contexte) =>
  createTool({
    id: outil.nom,
    description: outil.description,
    inputSchema: outil.parametres,
    execute: async (args) => (await outil.executer(args, contexte)).texte,
  });

// Groq par son API compatible OpenAI : MAStra/AI SDK utilisent ce point d'accès et la clé GROQ_API_KEY
export const modeleMastra = () => {
  const groq = createOpenAICompatible({
    name: "groq",
    baseURL: process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1",
    apiKey: config.GROQ_API_KEY ?? "",
  });
  return groq(config.LLM_MODEL);
};

// Le SDK AI renvoie au tour suivant le champ reasoning_content de Groq, que Groq refuse en entrée avec gpt-oss :
// pour Mastra, préférez un modèle Groq sans raisonnement (LLM_MODEL=qwen/qwen3.8-27b).
export const reglagesMastra = () => ({
  ...(config.LLM_MODEL.includes("gpt-oss") && { providerOptions: { openaiCompatible: { reasoningEffort: "low" } } }),
});

export function agentMastra(outils: Outil[], contexte: Contexte, instructions: string) {
  return new Agent({
    id: "rhea",
    name: "Rhéa",
    instructions,
    model: modeleMastra(),
    tools: Object.fromEntries(outils.map((o) => [o.nom, versMastra(o, contexte)])),
  });
}
