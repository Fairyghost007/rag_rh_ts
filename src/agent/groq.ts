// L'agent avec Groq (API Chat Completions). Un outil se déclare en type function ; une demande d'appel revient dans
// tool_calls, et son résultat repart en message role: "tool", relié à la demande par tool_call_id.
import Groq from "groq-sdk";
import type { ChatCompletionMessageParam, ChatCompletionTool } from "groq-sdk/resources/chat/completions";
import type { Usage } from "../llm.ts";
import { avecReprises } from "../repris.ts";
import type { AppelOutil, LlmAgent, Message } from "./llm-agent.ts";
import { schemaJson, type Outil } from "./outil.ts";

const MAX_TOKENS = 4096; // la réflexion des modèles gpt-oss compte dans cette limite

export const outilGroq = (outil: Outil): ChatCompletionTool => ({
  type: "function",
  function: {
    name: outil.nom,
    description: outil.description,
    parameters: schemaJson(outil),
  },
});

export function versGroq(systeme: string, messages: Message[]): ChatCompletionMessageParam[] {
  return [
    { role: "system", content: systeme },
    ...messages.flatMap((m): ChatCompletionMessageParam[] => {
      if (m.role === "utilisateur") return [{ role: "user", content: m.texte }];
      if (m.role === "outil") return [{ role: "tool", tool_call_id: m.id, content: m.texte }];
      return [
        {
          role: "assistant",
          content: m.texte || null,
          ...(m.appels.length > 0 && {
            tool_calls: m.appels.map((a) => ({
              id: a.id,
              type: "function" as const,
              function: { name: a.nom, arguments: JSON.stringify(a.arguments) },
            })),
          }),
        },
      ];
    }),
  ];
}

function lireArguments(texte: string): unknown {
  try {
    return JSON.parse(texte);
  } catch {
    return texte; // la boucle validera les arguments avec zod
  }
}

export function agentGroq(modele?: string, client?: Groq): LlmAgent {
  return async (systeme, messages, outils, options = {}) => {
    // Import différé : les tests de la boucle n'ont pas besoin de .env
    const modeleChoisi = modele ?? (await import("../config.ts")).config.LLM_MODEL;
    const groq = client ?? new Groq();
    const reponse = await avecReprises(() =>
      groq.chat.completions.create({
        model: modeleChoisi,
        max_completion_tokens: MAX_TOKENS,
        temperature: 0,
        ...(modeleChoisi.includes("gpt-oss") ? { reasoning_effort: "low" as const } : {}),
        messages: versGroq(systeme, messages),
        tools: outils.map(outilGroq), // toujours déclarés ; tool_choice interdit l'appel au dernier tour
        tool_choice: options.sansOutil ? "none" : "auto",
      }),
    );
    const choix = reponse.choices[0];
    if (!choix) throw new Error("Réponse vide de Groq");
    if (choix.finish_reason === "length") throw new Error("Réponse coupée par la limite de tokens");
    if (choix.finish_reason !== "stop" && choix.finish_reason !== "tool_calls") {
      throw new Error(`Réponse interrompue : ${choix.finish_reason}`);
    }
    const appels: AppelOutil[] = (choix.message.tool_calls ?? []).map((appel) => ({
      id: appel.id,
      nom: appel.function.name,
      arguments: lireArguments(appel.function.arguments),
    }));
    const u = reponse.usage;
    const details = u?.prompt_tokens_details as { cached_tokens?: number | null } | undefined;
    const usage: Usage = {
      entree: u?.prompt_tokens ?? 0,
      enCache: details?.cached_tokens ?? 0,
      sortie: u?.completion_tokens ?? 0,
    };
    return { texte: choix.message.content ?? "", appels, usage, brut: [] };
  };
}
