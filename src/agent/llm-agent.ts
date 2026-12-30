// Le LLM de l'agent : il reçoit la conversation et la liste des outils, et rend soit une réponse, soit des demandes
// d'appel d'outil. La conversation suit un format commun ; l'adaptateur Groq la traduit pour l'API Chat Completions
import type { Usage } from "../llm.ts";
import type { Resultat } from "../recherche/vectorielle.ts";
import { agentGroq } from "./groq.ts";
import type { Outil } from "./outil.ts";

// Une demande d'appel : l'identifiant donné par l'API relie l'appel à son résultat
export type AppelOutil = { id: string; nom: string; arguments: unknown };

export type Message =
  | { role: "utilisateur"; texte: string }
  // brut : la réponse telle que l'API l'a rendue, renvoyée telle quelle au tour suivant
  | { role: "assistant"; texte: string; appels: AppelOutil[]; brut?: unknown[] }
  | { role: "outil"; id: string; nom: string; texte: string; passages?: Resultat[]; erreur: boolean };

export type ReponseAgent = { texte: string; appels: AppelOutil[]; usage: Usage; brut: unknown[] };
// sansOutil : le dernier tour. Le LLM doit répondre avec ce qu'il a, sans demander d'appel
export type OptionsAppel = { sansOutil?: boolean };
export type LlmAgent = (systeme: string, messages: Message[], outils: Outil[], options?: OptionsAppel) => Promise<ReponseAgent>;

// Groq : API compatible OpenAI, avec appels d'outils au format function
export function creerLlmAgent(modele?: string): LlmAgent {
  return agentGroq(modele);
}
