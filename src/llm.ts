// Envoyer un prompt au LLM configuré dans .env (Groq) et lire sa réponse, avec les tokens consommés.
// Le prompt arrive en deux parties : un début qui se répète d'un appel à l'autre (le document entier), puis la fin,
// propre à chaque appel. Groq met en cache automatiquement les débuts de prompt identiques.
import Groq from "groq-sdk";
import { config } from "./config.ts";
import { avecReprises } from "./repris.ts";
import { apercu, etape } from "./trace/trace.ts";

export { avecReprises };
export type Usage = { entree: number; enCache: number; sortie: number; ecritCache?: number };
export type Llm = (debut: string, fin: string) => Promise<{ texte: string; usage: Usage }>;

const MAX_TOKENS = 1024; // plafond de la sortie (réflexion comprise chez gpt-oss), large pour une ou deux phrases

// Groq : API compatible OpenAI. Les modèles gpt-oss réfléchissent avant de répondre ; un effort faible suffit
// pour une ou deux phrases, et évite de consommer tout le plafond en réflexion.
function appelGroq(modele: string): Llm {
  const client = new Groq({ apiKey: config.GROQ_API_KEY });
  const reflechit = modele.includes("gpt-oss");
  return async (debut, fin) => {
    return etape("appel-llm", "Appel au LLM", async () => {
      const reponse = await avecReprises(() =>
        client.chat.completions.create({
          model: modele,
          max_completion_tokens: MAX_TOKENS,
          temperature: 0,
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
    }, (r) => ({
      resume: `${r.usage.entree} tokens en entrée, ${r.usage.sortie} en sortie`,
      usage: r.usage,
      modele: { fournisseur: config.LLM_PROVIDER, modele },
      details: { consigne: apercu(debut, 4000), message: apercu(fin, 4000), reponse: apercu(r.texte, 2000) },
    }));
  };
}

const APPELS = { groq: appelGroq };

export const creerLlm = (modele = config.LLM_MODEL): Llm => APPELS[config.LLM_PROVIDER](modele);
