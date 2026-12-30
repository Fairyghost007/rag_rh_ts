// Le palier gratuit Groq limite à 10 requêtes/minute par modèle, et le réseau peut occasionnellement faillir :
// on réessaie quelques fois avant d'abandonner. Un quota journalier épuisé, lui, ne se résout pas par un nouvel essai
const attendre = (ms: number) => new Promise((resoudre) => setTimeout(resoudre, ms));

export async function avecReprises<T>(appel: () => Promise<T>): Promise<T> {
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
