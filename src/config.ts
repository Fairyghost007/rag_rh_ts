// Lecture et validation de la configuration du projet, lue dans le fichier .env
import { z } from "zod";

z.config(z.locales.fr()); // messages d'erreur en français

const Schema = z
  .object({
    LLM_PROVIDER: z.enum(["groq"]).default("groq"),
    LLM_MODEL: z.string().min(1, "indiquez le modèle qui rédige les réponses"),
    JUGE_MODEL: z.string().optional(), // le modèle du juge d'évaluation, chez Groq ; vide ou absent : LLM_MODEL
    GEMINI_API_KEY: z.string().optional(), // RAG géré : Gemini API File Search
    FILE_SEARCH_MODEL: z.string().default("gemini-3.5-flash-lite"),
    VERIFICATION: z.enum(["oui", "non"]).default("non"),
    CACHE_SEMANTIQUE: z.enum(["oui", "non"]).default("non"), // cache sémantique (chapitre 15, mesuré avant activation)
    CACHE_SEUIL: z.coerce.number().default(0.92), // similarité minimale pour réutiliser une réponse // vérification des affirmations avant la réponse (mesurée en Ch14) // le modèle Gemini qui utilise l'outil file_search
    EMBEDDING_PROVIDER: z.enum(["jina", "voyage"]).default("jina"),
    EMBEDDING_MODEL: z.string().min(1, "indiquez le modèle d'embedding"),
    GROQ_API_KEY: z.string().optional(),
    JINA_API_KEY: z.string().optional(),
    VOYAGE_API_KEY: z.string().optional(),
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, "attendu : postgres://utilisateur:mot-de-passe@hôte:port/base"),
  })
  .superRefine((env, ctx) => {
    // Chaque fournisseur utilisé doit avoir sa clé
    const cles = {
      groq: "GROQ_API_KEY",
      jina: "JINA_API_KEY",
      voyage: "VOYAGE_API_KEY",
    } as const;
    for (const fournisseur of [env.LLM_PROVIDER, env.EMBEDDING_PROVIDER]) {
      const cle = cles[fournisseur];
      if (!env[cle]) {
        ctx.addIssue({
          code: "custom",
          path: [cle],
          message: `clé requise, car le fournisseur ${fournisseur} est utilisé`,
        });
      }
    }
  });

export type Config = z.infer<typeof Schema>;

const resultat = Schema.safeParse(process.env);
if (!resultat.success) {
  console.error("Configuration invalide dans .env :\n" + z.prettifyError(resultat.error));
  process.exit(1);
}

export const config: Config = resultat.data;