// Envoyer un prompt au LLM configuré dans .env (Groq) et lire sa réponse, avec les tokens consommés.
// Le prompt arrive en deux parties : un début qui se répète d'un appel à l'autre (le document entier), puis la fin,
// propre à chaque appel. Groq met en cache automatiquement les débuts de prompt identiques.
import Groq from "groq-sdk";
import { config } from "./config.ts";

export type Usage = { entree: number; enCache: number; sortie: number }; // enCache : tokens d'entrée relus dans le cache
export type Llm = (debut: string, fin: string) => Promise<{ texte: string; usage: Usage }>;

const MAX_TOKENS = 1024; // plafond de la sortie (réflexion comprise chez gpt-oss), large pour une ou deux phrases

const attendre = (ms: number) => new Promise((resoudre) => setTimeout(resoudre, ms));

// Le palier gratuit Groq limite à 10 requêtes/minute par modèle, et le réseau peut occasionnellement faillir :
// on réessaie quelques fois avant d'abandonner. Un quota journalier épuisé, lui, ne se résout pas par un nouvel essai
async function avecReprises<T>(appel: () => Promise<T>): Promise<T> {
  for (let essai = 1; ; essai++) {
    try {
      return await appel();
    } catch (erreur) {
      const message = String((erreur as { message?: string })?.message ?? erreur);
      const statut = (erreur as { status?: number })?.status;
      if (essai >= 8 || /requests per day/i.test(message)) throw erreur;
      const delai = statut === 429 ? 1500 * essai : Math.min(10000, 1000 * 2 ** (essai - 1));
      await attendre(delai);
    }
  }
}

// Groq : API compatible OpenAI. Les modèles gpt-oss réfléchissent avant de répondre ; un effort faible suffit
// pour une ou deux phrases, et évite de consommer tout le plafond en réflexion.
function appelGroq(modele: string): Llm {
  const client = new Groq({ apiKey: config.GROQ_API_KEY });
  const reflechit = modele.includes("gpt-oss");
  return async (debut, fin) => {
    const reponse = await avecReprises(() =>
      client.chat.completions.create({
        model: modele,
        max_completion_tokens: MAX_TOKENS,
        temperature: 0, // un juge déterministe : la même réponse reçoit le même verdict
        ...(reflechit ? { reasoning_effort: "low" as const } : {}),
        messages: [{ role: "user", content: `${debut}\n\n${fin}` }],
      }),
    );
    const usage = reponse.usage;
    const enCache = usage?.prompt_tokens_details?.cached_tokens ?? 0;
    return {
      texte: reponse.choices[0]?.message.content ?? "",
      usage: { entree: usage?.prompt_tokens ?? 0, enCache, sortie: usage?.completion_tokens ?? 0 },
    };
  };
}

const APPELS = { groq: appelGroq };

// modele : celui de .env par défaut ; le juge d'évaluation peut en prendre un autre, chez Groq
export const creerLlm = (modele = config.LLM_MODEL): Llm => APPELS[config.LLM_PROVIDER](modele);
