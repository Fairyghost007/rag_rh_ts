// Rhéa telle qu'on la sert : l'agent, avec ses outils et ses garde-fous. Un seul endroit pour la ligne de commande,
// le serveur et l'évaluation : ce qu'on essaie au terminal est exactement ce que les salariés utilisent.
import type pg from "pg";
import { config } from "../config.ts";
import { PASSAGES_DEMANDES } from "../generation/prompt.ts";
import { creerLlm } from "../llm.ts";
import { condenser } from "../recherche/conversation.ts";
import { trouverPassages } from "../recherche/passages.ts";
import type { Agent, Recherche } from "./boucle.ts";
import { chercherDocuments } from "./chercher.ts";
import { creerLlmAgent } from "./llm-agent.ts";
import { consulterOrganigramme } from "./organigramme.ts";
import { calculerIndemniteKm, consulterProfil, consulterSolde, ouvrirTicket } from "./outils-rh.ts";
import { interrogerSoldes } from "./soldes-sql.ts";

export const PROMPT_AGENT = "prompts/rhea-agent.md";

export type OptionsRhea = {
  systeme: string; // le prompt de PROMPT_AGENT, lu une fois par l'appelant
  matricule?: string; // le salarié connecté
  recherche?: Recherche; // secours par défaut
  toursMax?: number;
  confirmer?: Agent["confirmer"];
  journaliser?: Agent["journaliser"];
};

// Les outils ne dépendent que de la base : on les crée une fois au démarrage du serveur
export function outilsDeRhea(pool: pg.Pool) {
  return [
    chercherDocuments((requete, date, profil) => trouverPassages(pool, requete, PASSAGES_DEMANDES, profil, date)),
    consulterSolde(pool),
    consulterProfil(pool),
    consulterOrganigramme(pool),
    interrogerSoldes(pool, creerLlm()),
    calculerIndemniteKm(),
    ouvrirTicket(pool),
  ];
}

export function assemblerRhea(outils: Agent["outils"], options: OptionsRhea): Agent {
  const llmSimple = creerLlm();
  return {
    llm: creerLlmAgent(),
    modele: { fournisseur: config.LLM_PROVIDER, modele: config.LLM_MODEL },
    outils,
    systeme: options.systeme,
    toursMax: options.toursMax,
    recherche: options.recherche ?? "secours",
    condenser: (question, historique) => condenser(question, historique, llmSimple),
    confirmer: options.confirmer,
    journaliser: options.journaliser,
    appelsDOffice: options.matricule ? [{ id: "organigramme-d-office", nom: "consulter_organigramme", arguments: { personne: null } }] : [],
  };
}
