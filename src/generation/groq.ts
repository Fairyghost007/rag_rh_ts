// Répondre avec Groq : pas de citations natives ni de json_schema strict sur nos modèles, mais un mode JSON et un flux.
// Les passages sont donc numérotés dans le prompt (src/generation/prompt.ts), et Rhéa cite avec [n].
import type Groq from "groq-sdk";
import type { ChatCompletionChunk } from "groq-sdk/resources/chat/completions";
import { z } from "zod";
import type { Usage } from "../llm.ts";
import type { Generation, Morceau } from "./generateur.ts";
import type { PromptAugmente } from "./prompt.ts";
import { ReponseRhea, type DemandeJson } from "./structure.ts";

// Assez pour quelques phrases. Les modèles gpt-oss comptent leur réflexion dans cette limite : effort faible pour aller droit au but
const MAX_TOKENS = 4096;
const EFFORT = "low" as const;

type UsageGroq = {
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  prompt_tokens_details?: { cached_tokens?: number | null } | null;
};

const usageDe = (usage?: UsageGroq | null): Usage => ({
  entree: usage?.prompt_tokens ?? 0,
  enCache: usage?.prompt_tokens_details?.cached_tokens ?? 0,
  sortie: usage?.completion_tokens ?? 0,
});

// Le schéma JSON tiré de zod : Groq garantit un JSON valide (json_object), pas la forme exacte ;
// structure.ts valide donc la réponse et demande un second essai si besoin
export const CONSIGNE_JSON =
  "Réponds uniquement par un objet JSON conforme à ce schéma : " +
  `${JSON.stringify(z.toJSONSchema(ReponseRhea))}. ` +
  "N'ajoute aucun texte ni balise Markdown autour du JSON.";

const messageUtilisateur = (prompt: PromptAugmente, json?: DemandeJson) =>
  json
    ? [prompt.utilisateur, CONSIGNE_JSON, json.consigne].filter(Boolean).join("\n\n")
    : prompt.utilisateur;

const optionsCommunes = (modele: string, json?: DemandeJson, effort = EFFORT) => ({
  model: modele,
  max_completion_tokens: MAX_TOKENS,
  ...(effort ? { reasoning_effort: effort } : {}),
  ...(json ? { response_format: { type: "json_object" as const } } : {}),
});

// 1. Une réponse complète (ou la demande JSON), avec ses tokens
export async function repondreAvecGroq(
  client: Groq,
  modele: string,
  prompt: PromptAugmente,
  json?: DemandeJson,
  effort = EFFORT,
): Promise<Generation> {
  const reponse = await client.chat.completions.create({
    ...optionsCommunes(modele, json, effort),
    messages: [
      { role: "system", content: prompt.systeme },
      { role: "user", content: messageUtilisateur(prompt, json) },
    ],
  });
  const choix = reponse.choices[0];
  if (!choix) throw new Error("Réponse vide de Groq");
  if (choix.finish_reason === "length") throw new Error("Réponse coupée par la limite de tokens");
  if (choix.finish_reason !== "stop") throw new Error(`Réponse interrompue : ${choix.finish_reason}`);
  return { texte: choix.message.content ?? "", usage: usageDe(reponse.usage) };
}

// 2. En flux : les morceaux de texte dès qu'ils arrivent, puis la fin avec les tokens.
// signal : l'appel s'arrête si le client part avant la fin
export async function* streamerAvecGroq(
  client: Groq,
  modele: string,
  prompt: PromptAugmente,
  signal?: AbortSignal,
  effort = EFFORT,
): AsyncGenerator<Morceau> {
  const flux = (await client.chat.completions.create(
    {
      ...optionsCommunes(modele, undefined, effort),
      stream: true,
      stream_options: { include_usage: true }, // le dernier morceau porte les tokens consommés
      messages: [
        { role: "system", content: prompt.systeme },
        { role: "user", content: prompt.utilisateur },
      ],
    } as Parameters<Groq["chat"]["completions"]["create"]>[0],
    { signal },
  )) as unknown as AsyncIterable<ChatCompletionChunk & { usage?: UsageGroq | null }>;
  let termine = false;
  let finEnvoyee = false;
  for await (const morceau of flux) {
    const choix = morceau.choices?.[0];
    if (choix?.finish_reason === "length") throw new Error("Réponse coupée par la limite de tokens");
    if (choix?.finish_reason && choix.finish_reason !== "stop") {
      throw new Error(`Réponse interrompue : ${choix.finish_reason}`);
    }
    if (choix?.finish_reason === "stop") termine = true;
    const texte = choix?.delta?.content;
    if (texte) yield { type: "texte", texte };
    if (morceau.usage) {
      finEnvoyee = true;
      yield { type: "fin", usage: usageDe(morceau.usage) };
    }
  }
  if (!termine) throw new Error("Flux interrompu avant la fin de la réponse");
  if (!finEnvoyee) yield { type: "fin", usage: { entree: 0, enCache: 0, sortie: 0 } };
}
