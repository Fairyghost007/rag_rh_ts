// Les secrets dans les documents. Un salarié colle une clé d'API dans un ticket, un intranet garde un mot de passe :
// indexé, le secret peut ressortir dans une réponse. On le cherche à l'ingestion, avant le découpage, et on le remplace
// par [secret retiré]. Un secret trouvé est réputé compromis, il faut le révoquer (le bilan d'ingestion le rappelle).
// Ces motifs sont ceux des formats les plus courants ; un outil dédié (Betterleaks, trufflehog) couvre davantage de types.
import { inspect } from "node:util";

export const SECRETS: Record<string, RegExp> = {
  "clé Anthropic": /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
  "clé OpenAI": /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g,
  "clé AWS": /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, // ASIA : clé temporaire
  "jeton GitHub": /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|ghs_\d+_[\w-]+\.[\w-]+\.[\w-]+)\b/g,
  "jeton Slack": /\b(?:xox[abeprs]|xapp|xwfp)-[A-Za-z0-9-]{10,}/g,
  "clé privée": /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  "jeton JWT": /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  // Une chaîne de connexion avec un mot de passe : postgres://utilisateur:motdepasse@hôte. Un numéro de port n'en est pas un
  "chaîne de connexion": /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@[]*:(?!\d+[/?#])[^\s@]+@[^\s/]+/gi,
  // Un mot de passe donné en clair : « mot de passe : Ete2026! », « password=Soleil2026 ». Un chiffre est exigé
  "mot de passe": /\b(?:mot de passe|mdp|password|passwd|pwd)\b[^:=\n]{0,30}[:=]\s*\S*\d\S*/gi,
};

// Le texte caviardé, et les noms des règles qui ont réagi, jamais le secret : l'alerte ne doit pas devenir une fuite
export function caviarder(texte: string): { texte: string; regles: string[] } {
  const regles: string[] = [];
  let resultat = texte;
  for (const [nom, motif] of Object.entries(SECRETS)) {
    resultat = resultat.replace(motif, () => {
      if (!regles.includes(nom)) regles.push(nom);
      return "[secret retiré]";
    });
  }
  return { texte: resultat, regles };
}

// Une erreur prête pour le terminal : mise en forme comme console.error (la cause peut être dans error.cause ou
// le détail de PostgreSQL), puis caviardée. Le terminal d'un serveur finit souvent dans un journal
export const pourLeTerminal = (erreur: unknown) =>
  caviarder(`${inspect(erreur, { depth: 4 })}${erreur instanceof Error && "cause" in erreur ? `\nCause : ${inspect(erreur.cause, { depth: 4 })}` : ""}`).texte;
