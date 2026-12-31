// Valeurs minimales pour les tests qui importent la configuration sans .env : importé en premier, avant tout module
// qui lit src/config.ts. N'écrase pas les variables déjà présentes (npm test avec --env-file=.env, par exemple).
Object.assign(process.env, {
  LLM_PROVIDER: process.env.LLM_PROVIDER ?? "groq",
  LLM_MODEL: process.env.LLM_MODEL ?? "faux-modele",
  GROQ_API_KEY: process.env.GROQ_API_KEY ?? "faux-cle",
  EMBEDDING_PROVIDER: process.env.EMBEDDING_PROVIDER ?? "jina",
  EMBEDDING_MODEL: process.env.EMBEDDING_MODEL ?? "jina-embeddings-v3",
  JINA_API_KEY: process.env.JINA_API_KEY ?? "faux-cle",
  DATABASE_URL: process.env.DATABASE_URL ?? "postgres://ghoste:ghoste@127.0.0.1:1/ghoste",
});
