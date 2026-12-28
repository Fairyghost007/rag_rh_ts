# Suivi des chapitres — Rhéa, assistant RH de Kalyo

Une case `[x]` signifie que le chapitre est implémenté **et vérifié** dans les deux projets (`rag-projet-c1` en TypeScript, `rag-projet1-py` en Python), avec les tests et les commandes du chapitre exécutés. Le fichier est mis à jour, commité et poussé sur GitHub à chaque fin de chapitre.

## Progression

- [x] **Chapitre 1 — Introduction au RAG**
- [x] **Chapitre 2 — Mise en place de l'environnement** — Groq (LLM), Jina (embeddings), PostgreSQL + pgvector (ports 5433 / 5436)
- [x] **Chapitre 3 — Embeddings et similarité** — `jina-embeddings-v3` en 1024 dimensions natives, recherche en mémoire, paires et carte des sens
- [x] **Chapitre 4 — Ingestion des documents** — PDF/HTML/Markdown/JSON, métadonnées YAML/meta, dédoublonnage, pipeline (`donnees/documents.jsonl`, 127 documents identiques dans les deux langages)
- [x] **Chapitre 5 — Découpage des documents** — structurel, taille fixe, sémantique, parent-enfant, fenêtre de phrases, contextualisation par Groq (`donnees/chunks.jsonl`, 449 chunks identiques)
- [x] **Chapitre 6 — Base vectorielle et indexation** — schéma pgvector, HNSW, indexation incrémentale et filtres (`date_fin` pour les versions en vigueur), banc d'essai HNSW/IVFFlat
- [x] **Chapitre 7 — Générer une réponse sourcée** — prompt système versionné, passages numérotés, abstention, réponse JSON validée, API SSE et page de chat
- [ ] **Chapitre 8 — Évaluer un système RAG**
- [ ] **Chapitre 7 — Générer une réponse sourcée**
- [ ] **Chapitre 8 — Évaluer un système RAG**
- [ ] **Chapitre 9 — Améliorer la récupération**
- [ ] **Chapitre 10 — RAG agentique**
- [ ] **Chapitre 11 — RAG managé et frameworks**
- [ ] **Chapitre 12 — Au-delà du texte brut**
- [ ] **Chapitre 13 — Sécurité et confidentialité**
- [ ] **Chapitre 14 — Mise en production**
- [ ] **Chapitre 15 — Exploiter Rhéa en production**
- [ ] **Chapitre 16 — Rhéa dans les outils de l'entreprise**

## Tests à ce jour

| Chapitre | TypeScript (`npm test`) | Python (`python -m unittest`) |
| --- | --- | --- |
| 3 | 13 | 13 |
| 4 | 37 | 37 |
| 5 | 53 | 54 (dont 1 test de parité avec le corpus TS) |
| 6 | 72 | 73 (recherche testée sur PostgreSQL, pas PGlite) |
| 7 | 106 | 107 (dont 1 test de parité avec le corpus TS) |

## Adaptations par rapport au cours

- **Groq uniquement** pour la génération (`LLM_PROVIDER=groq`, `openai/gpt-oss-120b`) ; pas d'Anthropic, d'OpenAI ni d'Ollama.
- **Jina `jina-embeddings-v3`** (1024 dimensions, API distante) dans les deux projets ; pas de modèle local ni de `@huggingface/transformers`.
- **Estimation des tokens** `ceil(longueur / 4)` dans les deux langages (pas de tokenizer local).
- **Deux bases indépendantes** : PostgreSQL/pgvector sur `5433` (TypeScript, `ghoste`) et `5436` (Python, `ghoste`), pour pouvoir tourner en même temps.
- **Python** : `pdfplumber`, `beautifulsoup4` + `markdownify`, PyYAML, Pydantic, Groq SDK, `unittest` ; segmentation en phrases par règles proches d'`Intl.Segmenter` (133 phrases sur `POL-NF-01`, identique à TypeScript).
- **Chapitre 6** : les tests TypeScript utilisent PGlite (PostgreSQL dans le processus, sans Docker) ; les tests Python utilisent un schéma isolé dans la base PostgreSQL du projet (`docker compose up -d --wait`), car PGlite n'existe pas en Python. `test/exemples/recherche.json` est commun aux deux projets, généré avec Jina `jina-embeddings-v3`.
- **Chapitre 7** : Groq n'a ni citations natives ni `json_schema` strict → les passages sont numérotés dans le prompt et cités en `[n]` ; le mode JSON (`json_object`) est validé par zod / Pydantic avec un second essai. `src/generation/abstention.ts` / `.py` : seuil recalibré à **0,33** pour Jina (0,48 dans le cours pour `bge-m3`), d'après `seuils`. Serveur SSE en Node `http` (TS) et FastAPI + uvicorn (Python), même page `public/index.html`.

## Points à trancher aux chapitres suivants

- **Chapitre 11** : Gemini API File Search pour le RAG managé (nécessite `GEMINI_API_KEY`, gratuit ; données fictives Kalyo hébergées par Google).
- **Chapitre 12** : OCR local Tesseract (à installer avec `brew install tesseract` + français) à la place de la vision Gemini/macOS.
