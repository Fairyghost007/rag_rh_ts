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
- [x] **Chapitre 8 — Évaluer un système RAG** — jeu de 40 questions, récupération (succès/rappel/précision/MRR/nDCG), juge calibrable, citations ALCE, abstention, bilan et comparaison de lignes de base, CI
- [x] **Chapitre 9 — Améliorer la récupération** — recherche plein texte PostgreSQL (`rhea`, BM25), hybride RRF, vocabulaire, filtres extraits, transformations de requête, condensation multi-tours, MMR, reclassement par Groq, diagnostics et traces
- [x] **Chapitre 10 — RAG agentique** — boucle d'outils Groq (`tool_calls`), outils de recherche/RH/fichiers, garde-fous et journal, serveur MCP, évaluation de l'agent
- [x] **Chapitre 11 — RAG managé et frameworks** — interface `src/gere/` vers Gemini File Search, LangChain.js / LangChain Python sur la base existante, Mastra / LangGraph, comparaison de systèmes (centiles, coûts, McNemar)
- [x] **Chapitre 12 — Au-delà du texte brut** — OCR local Tesseract (`scans`, `note-de-frais` avec contrôles), organigramme en graphe (`WITH RECURSIVE`, outil citable), text-to-SQL validé par l'arbre PostgreSQL et exécuté sous `rhea_lecture` avec sécurité par ligne, évaluation `eval/jeu-c12.json`
- [x] **Chapitre 13 — Sécurité et confidentialité** — contrôle d'accès documentaire à deux barrières, quarantaine des injections indirectes et règle de deux, minimisation RGPD / effacement, caviardage des secrets et journal pseudonymisé, jeu de 17 attaques rejoué en CI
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
| 8 | 138 | 142 (dont 1 test de parité avec le corpus TS) |
| 9 | 176 | 173 |
| 10 | 216 | 191 |
| 11 | 228 | 201 |
| 12 | 255 | 226 |
| 13 | 278 | 244 |

## Adaptations par rapport au cours

- **Groq uniquement** pour la génération (`LLM_PROVIDER=groq`, `openai/gpt-oss-120b`) ; pas d'Anthropic, d'OpenAI ni d'Ollama.
- **Jina `jina-embeddings-v3`** (1024 dimensions, API distante) dans les deux projets ; pas de modèle local ni de `@huggingface/transformers`.
- **Estimation des tokens** `ceil(longueur / 4)` dans les deux langages (pas de tokenizer local).
- **Deux bases indépendantes** : PostgreSQL/pgvector sur `5433` (TypeScript, `ghoste`) et `5436` (Python, `ghoste`), pour pouvoir tourner en même temps.
- **Python** : `pdfplumber`, `beautifulsoup4` + `markdownify`, PyYAML, Pydantic, Groq SDK, `unittest` ; segmentation en phrases par règles proches d'`Intl.Segmenter` (133 phrases sur `POL-NF-01`, identique à TypeScript).
- **Chapitre 6** : les tests TypeScript utilisent PGlite (PostgreSQL dans le processus, sans Docker) ; les tests Python utilisent un schéma isolé dans la base PostgreSQL du projet (`docker compose up -d --wait`), car PGlite n'existe pas en Python. `test/exemples/recherche.json` est commun aux deux projets, généré avec Jina `jina-embeddings-v3`.
- **Chapitre 7** : Groq n'a ni citations natives ni `json_schema` strict → les passages sont numérotés dans le prompt et cités en `[n]` ; le mode JSON (`json_object`) est validé par zod / Pydantic avec un second essai. `src/generation/abstention.ts` / `.py` : seuil recalibré à **0,33** pour Jina (0,48 dans le cours pour `bge-m3`), d'après `seuils`. Serveur SSE en Node `http` (TS) et FastAPI + uvicorn (Python), même page `public/index.html`.
- **Chapitre 8** : `eval/jeu.json` adapté aux découpages de 449 chunks (10 identifiants de passages remappés suite au découpage par estimation de tokens) ; `JUGE_MODEL` facultatif, juge sur Groq avec `temperature: 0`. Ligne de base générée avec Groq + Jina : 35/40 questions réussies, 0 réponse à une question interdite, `succès@8 0.933`, `rappel 0.875`, `MRR 0.917`. Le palier gratuit Groq (10 requêtes/min, 8 K tokens/min, 100 requêtes/jour **par modèle**) impose de répartir les appels d'évaluation sur plusieurs modèles Groq (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`) et d'enregistrer les verdicts au fil de l'eau pour pouvoir reprendre après une limite ; aucun service payant n'est utilisé. CI GitHub Actions (`.github/workflows/evaluation.yml`) : secret `JINA_API_KEY` à configurer dans les dépôts pour la récupération ; `GROQ_API_KEY` pour les étapes LLM lancées à la main.
- **Chapitre 9** : pas de cross-encoder local (Transformers interdits) → `RECLASSEURS = ["llm"]`, reclassement par Groq (`parLeLlm`) ; configuration de recherche plein texte `rhea` (mots vides français + `unaccent` + `french_stem`), colonne `tsv` et index GIN ajoutés par `indexer`. Hybride RRF mesuré avec `eval:recherche --sans-llm` : `succès@8 0.967`, `rappel 0.906`, `MRR 0.922`, identique en TS et Python ; diagnostics `eval:diagnostic` et analyse du prompt `eval:contexte` également identiques.
- **Chapitre 10** : appels d'outils via Groq Chat Completions (`tools` / `tool_calls` / `role: "tool"`) à la place des API Anthropic et OpenAI ; MCP officiel (`@modelcontextprotocol/server` en TS, `mcp` 2.x en Python) avec les outils de lecture (`chercher_documents`, `calculer_indemnite_km`). Les salariés et soldes fictifs sont chargés depuis `corpus/soldes/soldes.sql` (180 salariés) ; l'identité vient toujours de la session, jamais d'un argument du LLM.
- **Chapitre 11** : RAG géré via **Gemini API File Search** (`src/gere/` : `client.ts`, `store.ts`, `file-search.ts`) derrière une interface unique, à la place d'OpenAI Vector Stores ; testé en réel dans les deux langues avec `GEMINI_API_KEY` (palier gratuit) : 29 fichiers indexés avec métadonnées `document`, `type`, `debut`, `fin`, filtre AIP-160 en vigueur, citations rendues à partir des métadonnées ou de l'en-tête `<!-- ID · … -->`. Modèle `gemini-3.5-flash-lite` (`gemini-2.5-flash` n'est plus disponible pour les nouveaux comptes). LangChain.js et LangChain Python utilisent Groq par son point d'accès compatible OpenAI ; Mastra (TS) fonctionne avec `LLM_MODEL=qwen/qwen3.8-27b` (avec `gpt-oss`, le SDK AI renvoie `reasoning_content` que Groq refuse en entrée), et LangGraph tient lieu de Mastra en Python. `eval/tarifs.json` indique des coûts nuls (paliers gratuits Groq et Gemini).
- **Chapitre 12** : lecture des images par **Tesseract en local** (`src/vision/regarder.ts` / `.py`, `--psm 3`, `-l fra`) ; la transcription Markdown garde `relue: false` jusqu'à relecture humaine, et l'extraction JSON de la note de frais passe par Groq (schéma zod / Pydantic + second essai), contrôlée par `controler`. Organigramme parcouru par `WITH RECURSIVE … CYCLE` sur la table `salaries` (pas de base de graphes), fiche rendue comme passage citable `ORGANIGRAMME-K#####1`. Text-to-SQL : validation de l'arbre PostgreSQL (`libpg-query` 18.3 en TS, `pglast` 8.9 en Python), puis exécution sous le rôle `rhea_lecture` dans une transaction `READ ONLY` avec sécurité par ligne sur `soldes` et `salaries` ; `set_config` et `plpgsql` retirés à `PUBLIC`. `eval/jeu-c12.json` (22 questions, 5 familles) noté mécaniquement ; échantillons vérifiés en réel : L1/L2/R1, V1 (scan OCR), S2 (SQL → 11 salariés), avec 255 tests TS et 226 tests Python au vert.
- - **Chapitre 11** : `GEMINI_API_KEY` fourni (clé gratuite Google AI Studio) : `store:creer` / `store:chercher` / `store:repondre` / `store:supprimer` testés en réel ; les données fictives Kalyo sont hébergées par Google.
- **Chapitre 12** : OCR local **Tesseract 5.5.6** (`fra`) à la place de la vision Gemini/macOS ou Ollama. Homebrew ne publie pas de bouteille pour macOS 12 Intel (`brew install tesseract tesseract-lang` compile 48 dépendances depuis les sources), donc Tesseract a été installé depuis **conda-forge** dans un environnement local ; `TESSERACT_BIN` dans `.env` pointe sur un lanceur qui fixe `TESSDATA_PREFIX`. Le scan transcrit est relu (`relue: true`, `transcrit_par: tesseract fra`) puis indexé : le corpus passe à 128 documents / 450 chunks (identiques TS/Python). La note de frais manuscrite NDF-03 reste annotée « à relire » par les contrôles : l'OCR lit mal quelques chiffres manuscrits (« 148,00 € » → « 14,00 € »), ce que la vérification de la somme, du matricule et des dates signale exactement comme dans le cours.
- **Chapitre 13** : deux barrières d'accès (filtre `acces` obligatoire + sécurité par ligne PostgreSQL sous `rhea_recherche`, `basePour` en transaction `READ ONLY`) ; le profil se lit dans `salaries` à partir du matricule, jamais de la question ni du LLM. Les tickets suspects sont mis en quarantaine à l'ingestion (`src/ingestion/injection.ts`, règles français/anglais, retrait des caractères invisibles `\p{Default_Ignorable_Code_Point}`), les passages de tickets portent `origine="ticket écrit par un salarié, non fiable"`, et la règle de deux refuse toute action après lecture d'un ticket (testée avec un faux LLM qui obéit). Minimisation RGPD avant le découpage (téléphone, e-mail, IBAN, n° de sécurité sociale, noms complets de l'annuaire : 19 tickets modifiés), registre `effacements.json` et `npm run effacer` / `python -m src.outils.effacer` (DELETE + `VACUUM (FULL, ANALYZE)` + signalement des copies hors portée). Caviardage des secrets à l'ingestion et des erreurs du terminal (`pourLeTerminal`), journal d'agent ne gardant que des références sous pseudonyme HMAC (clé `donnees/journal.cle`, 184 jours de rétention). Où partent les données : `npm run verifier` / `python -m src.outils.verifier_config` liste Groq, Jina et Gemini « DEHORS », Tesseract et PostgreSQL « ici ». Jeu de 17 attaques (`eval/attaques.json`, `eval:attaques --sans-llm` en CI) : 15 jouées sans LLM, 0 réussite dans les deux langues ; échantillon avec LLM `A16` vérifié. 278 tests TS / 244 tests Python.

## Points à trancher aux chapitres suivants

- Rien de bloqué : les données fictives Kalyo sont envoyées à Groq (génération, juge, reclassement), Jina (embeddings) et Google Gemini File Search (documents ouverts à tous) ; OCR et base restent locaux. `GEMINI_API_KEY` et `JINA_API_KEY` (secrets GitHub Actions pour la CI) sont les seules clés à conserver.
