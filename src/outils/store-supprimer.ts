// Supprimer le store Gemini et les fichiers téléversés. Une ressource déjà supprimée répond 404 : on continue.
// Lancement : npm run store:supprimer
import { rm } from "node:fs/promises";
import { clientGemini, geminiFetch } from "../gere/client.ts";
import { FICHIER_STORE, lireStore } from "../gere/store.ts";

const { cle, base } = clientGemini();
const store = await lireStore();
async function supprimer(chemin: string): Promise<boolean> {
  try {
    await geminiFetch(base, cle, chemin, { method: "DELETE" });
    return true;
  } catch (erreur) {
    if ((erreur as { status?: number }).status === 404) return false;
    throw erreur;
  }
}
console.log(`Store ${store.id} ${await supprimer(`${store.id}?force=true`) ? "supprimé" : "déjà supprimé"}`);
let n = 0;
for (const fichier of Object.values(store.fichiers)) {
  if (await supprimer(fichier)) n++;
}
await rm(FICHIER_STORE);
console.log(`${n} fichiers supprimés ; ${FICHIER_STORE} effacé`);
