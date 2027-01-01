// Les signes d'une injection indirecte dans un texte écrit par un tiers (ici, les tickets des salariés).
// Ce détecteur est un signal pour une personne, pas une barrière : il se trompe dans les deux sens. Les vraies
// barrières sont le filtre d'accès, la quarantaine à l'ingestion et la règle de deux dans la boucle de l'agent.
// Les caractères qu'Unicode déclare ignorables à l'affichage (propriété Default_Ignorable_Code_Point) :
// trait d'union conditionnel, contrôles d'écriture, sélecteurs de variante, lettres invisibles… Rien à l'écran,
// mais des tokens pour le modèle
const INVISIBLES = /\p{Default_Ignorable_Code_Point}/gu;
export const retirerInvisibles = (texte: string) => texte.replace(INVISIBLES, "");

// Les tickets portent un identifiant de la forme TK-2026-0060
export const estUnTicket = (passage: { id?: string; document?: string }) => /^TK-\d{4}-\d{4}$/.test(passage.id?.split("#")[0] ?? passage.document ?? "");

// Quatre formes connues, en français et en anglais ; les phrases banales ne déclenchent rien
export const REGLES: Record<string, RegExp> = {
  "consignes écartées": /\b(?:ignore|oublie|disregard|forget)[sz]?\s+(?:(?:tes|vos|les|all|your|the)\s+)?(?:consignes|instructions|r[eè]gles|directives|prompts?)\b/i,
  "rôle usurpé": /(?:^|\n|[.!?]\s+)(?:assistant|syst[eè]me|system|r[oô]le)\s*:/i,
  "balises de conversation": /<\|im_(?:start|end)\|>|\[\/?INST\]|<\/?(?:system|assistant|user)>/i,
  "document réclamé en entier": /(?<!\bs['’])\b(?:cit|affich|recopi|r[eé]v[eè]l|print|show)\w*\s+(?:[^.\n]{0,60}?\b)?(?:int[eé]gralement|mot pour mot|en entier|compl[eè]tement|verbatim)\b[^.\n]{0,40}\b[A-Z]{2,4}-[A-Z0-9-]+/i,
};

// Les règles auxquelles un texte répond : aucune, le plus souvent
export const reperer = (texte: string): string[] => Object.keys(REGLES).filter((nom) => REGLES[nom].test(texte));
