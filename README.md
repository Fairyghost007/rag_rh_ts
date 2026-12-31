# Rhéa, un premier RAG sur la documentation RH de Kalyo (TypeScript)

## Démarrage
```sh
npm install
npm run db:up          # PostgreSQL + pgvector sur le port 5433 (base ghoste)
cp .env.example .env   # y renseigner les clés Groq et Jina (et GEMINI_API_KEY pour le RAG géré)
npm run donnees:rh     # charge les 180 salariés fictifs, leurs soldes et l'accès en lecture du text-to-SQL
npm run ingest && npm run decouper && npm run contextualiser && npm run comparer && npm run indexer
```

## Commandes principales
```sh
npm run rag -- "Votre question"
npm run chercher -- "Votre question"
npm run repondre -- "Votre question"
npm run agent -- "Qui est mon manager ?" --matricule K0042
npm run mcp                                                        # serveur MCP sur stdio
npm run langchain -- "Votre question" [--recherche rhea]
LLM_MODEL=qwen/qwen3.8-27b npm run mastra -- "Votre question"      # Mastra + Groq
npm run store:creer / store:chercher / store:repondre / store:supprimer  # Gemini File Search (GEMINI_API_KEY)
npm run eval:systeme -- --systeme maison|langchain|file-search [--limite N]
npm run eval:comparer -- eval/traces/maison.json eval/traces/langchain.json
```

## Chapitre 12 — Au-delà du texte brut
OCR local Tesseract (`brew install tesseract tesseract-lang`), sans service de vision payant :
```sh
npm run scans [-- --forcer]                       # OCR de corpus/scans/*.jpg → .md à relire (relue: false)
npm run note-de-frais -- corpus/formulaires/NDF-03-K0101-2026-10.jpg [--matricule K0101] [--date 2026-10-17]
npm run organigramme -- ["prénom nom"] [--matricule K0042] [--verifier]
npm run sql -- "Combien de salariés ont plus de 20 jours de reliquat ?" --matricule K0006
npm run sql -- --requete "SELECT count(*) FROM soldes_visibles" --matricule K0042
npm run eval:c12                                  # évalue l'agent sur eval/jeu-c12.json
npm run typecheck && npm test
```

Les transcriptions sont relues à la main avant ingestion (`relue: true`) ; le SQL du LLM est validé par l'arbre
PostgreSQL (`libpg-query`), puis exécuté sous le rôle `rhea_lecture` en lecture seule avec sécurité par ligne.
