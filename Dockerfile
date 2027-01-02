# Image de production de Rhéa (TypeScript). Le corpus et les secrets ne sont pas dans l'image :
# le compose les monte en lecture seule au démarrage.
FROM node:22-bookworm-slim
WORKDIR /app

# 1. Dépendances de production seulement
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# 2. Code de l'application, prompts, interface et corpus de référence (effacements.json, jeux)
COPY . .

# 3. Dossiers où Rhéa écrit (données dérivées, journal, effacements, tâches) : le compose les monte en volume
RUN mkdir -p donnees journal secrets && chmod 700 secrets
ENV NODE_ENV=production
ENV TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata

# 4. OCR local (Tesseract) : aucun service de vision payant
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-fra \
    && rm -rf /var/lib/apt/lists/*

EXPOSE 3000
CMD ["node", "--env-file=.env", "src/outils/lancer-serveur.ts"]
