// Lancer le serveur de production de Rhéa : la page de chat sur http://localhost:3000, la vue Trace sur /trace,
// et POST /ask en flux. C'est la même Rhéa que la ligne de commande (src/agent/rhea.ts).
// Lancement : npm run serveur (Ctrl+C pour l'arrêter)
import { creerServeurRhea } from "../api/serveur-rhea.ts";
import { config } from "../config.ts";
import { pool } from "../db.ts";
import { nomDuModele } from "../embeddings/fournisseurs.ts";
import { MODELE_DU_SEUIL } from "../generation/abstention.ts";

const PORT = Number(process.env.PORT ?? 3000);
if (nomDuModele() !== MODELE_DU_SEUIL) {
  console.warn(`Attention : le seuil d'abstention a été mesuré avec ${MODELE_DU_SEUIL}, pas avec ${nomDuModele()}. Relancez npm run seuils`);
}
const serveur = await creerServeurRhea(pool);
serveur.listen(PORT, "127.0.0.1", () => {
  console.log(`Rhéa écoute sur http://localhost:${PORT} (${config.LLM_PROVIDER} ${config.LLM_MODEL}, vue trace sur /trace)`);
});
