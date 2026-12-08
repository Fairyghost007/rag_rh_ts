# Un premier RAG : Rhéa répond à une question à partir de la FAQ RH de Kalyo.
### Lancement : node --env-file=.env premier-rag.ts "Votre question"

# Base de données: PostgreSQL avec l'extension pgvector, pour le développement local.
### Démarrage : npm run db:up. Arrêt : npm run db:down (les données sont conservées dans le volume).