// Les protections de charge de Rhéa, à un seul endroit : un disjoncteur devant les appels LLM, un limiteur
// de concurrence sur le serveur. Pas de fournisseur de repli : le projet tourne sur Groq uniquement
// (voir AVANCEMENT.md), une panne du fournisseur rend une réponse réduite et la route /sante le signale.
import { Disjoncteur } from "./disjoncteur.ts";
import { Limiteur } from "./limiteur.ts";

export const disjoncteurLlm = new Disjoncteur();
export const limiteur = new Limiteur(Number(process.env.QUESTIONS_SIMULTANEES ?? 4), Number(process.env.QUESTIONS_EN_ATTENTE ?? 20));

export function sante() {
  return {
    statut: disjoncteurLlm.etat === "ouvert" ? "dégradé" : "ok",
    disjoncteur: disjoncteurLlm.etat,
    ...limiteur.occupation,
  };
}
