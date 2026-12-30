// Le client du RAG géré : Gemini API File Search (palier gratuit). Une seule porte d'entrée HTTP pour les outils
// src/outils/store-*.ts et src/gere/file-search.ts ; si la clé manque, l'erreur dit quoi ajouter dans .env.
// Les documents fictifs de Kalyo sont envoyés à Google : c'est le choix fait au chapitre 11 (voir AVANCEMENT.md).
export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

export function clientGemini(): { cle: string; base: string } {
  const cle = process.env.GEMINI_API_KEY;
  if (!cle) {
    throw new Error("GEMINI_API_KEY manque dans .env : créez une clé gratuite dans Google AI Studio pour le RAG géré");
  }
  return { cle, base: GEMINI_BASE };
}

// Un appel à l'API Gemini, avec la clé dans l'en-tête ; les erreurs gardent le statut HTTP.
// Les téléversements vont sur /upload/v1beta/..., à la racine de l'hôte, pas sous /v1beta/
export async function geminiFetch(base: string, cle: string, chemin: string, init: RequestInit = {}): Promise<Response> {
  const racine = chemin.startsWith("upload/") ? base.replace(/\/v1beta$/, "") : base;
  const reponse = await fetch(`${racine}/${chemin.replace(/^\//, "")}`, {
    ...init,
    headers: { "x-goog-api-key": cle, ...init.headers },
  });
  if (!reponse.ok) {
    throw Object.assign(new Error(`Gemini : HTTP ${reponse.status} ${await reponse.text()}`), { status: reponse.status });
  }
  return reponse;
}
