// Vérifier chaque réponse avant de la rendre : un LLM découpe la réponse en affirmations et dit chacune est établie
// par les passages lus. Une affirmation importante sans preuve déclenche une unique relance de l'agent ; si elle
// n'est toujours pas appuyée, Rhéa s'abstient. Option coupée par défaut (VERIFICATION=oui pour l'activer) : une
// mesure sur le jeu de production décide si elle corrige plus de réponses qu'elle n'en abîme.
import { z } from "zod";
import type { AppelJson } from "./structure.ts";

// Un essai, puis un second en disant ce qui n'allait pas ; une réponse illisible lève une erreur
async function demanderJson<T>(appeler: AppelJson, schema: z.ZodType<T>): Promise<T> {
  let consigne = "";
  for (let essai = 1; essai <= 2; essai++) {
    const r = await appeler(consigne);
    const lu = schema.safeParse(JSON.parse(r.texte));
    if (lu.success) return lu.data;
    consigne = `Attention : la réponse précédente était invalide (${z.prettifyError(lu.error)}). Rends uniquement l'objet JSON attendu.`;
  }
  throw new Error("JSON invalide après deux essais");
}

export const CONSIGNE_VERIFICATION = `Tu vérifies la réponse d'un assistant RH contre les passages que ses outils ont lus.
Découpe la réponse en affirmations. Pour chacune, dis si elle est appuyée par les passages, et si elle est importante pour répondre à la question.
Une affirmation dont l'importance n'est pas précisée compte comme importante. Ne juge pas la forme, seulement le soutien des faits.
Réponds uniquement par un objet JSON conforme au schéma.`;

export const Lue = z.object({
  affirmations: z.array(
    z.object({
      affirmation: z.string(),
      appuyee: z.boolean(),
      importante: z.boolean().default(true),
      raison: z.string(),
    }),
  ),
});

export type Affirmation = z.infer<typeof Lue>["affirmations"][number];
export type Verification = { appuyee: boolean; affirmations: Affirmation[]; illisible: boolean };

export async function verifierReponse(appeler: AppelJson, question: string, reponse: string, passages: { id: string; texte: string }[]): Promise<Verification> {
  const blocs = passages.map((p) => `<passage source="${p.id}">\n${p.texte}\n</passage>`).join("\n\n");
  const donnees = `<question>\n${question}\n</question>\n\n<passages>\n${blocs}\n</passages>\n\n<reponse>\n${reponse}\n</reponse>`;
  let lu: z.infer<typeof Lue> | null = null;
  try {
    lu = await demanderJson((consigne) => appeler(`${CONSIGNE_VERIFICATION}\nSchéma : ${JSON.stringify(z.toJSONSchema(Lue))}\n${consigne}\n${donnees}`), Lue);
  } catch {
    return { appuyee: true, affirmations: [], illisible: true }; // un vérificateur illisible ne bloque pas la réponse
  }
  const affirmations = lu.affirmations;
  return { appuyee: affirmations.every((a) => a.appuyee || !a.importante), affirmations, illisible: false };
}

export const relance = (v: Verification) =>
  `Ta réponse contient des affirmations que tes outils n'ont pas établies :\n` +
  v.affirmations.filter((a) => !a.appuyee && a.importante).map((a) => `- « ${a.affirmation} » : ${a.raison}`).join("\n") +
  `\nRéécris ta réponse en t'en tenant à ce que disent les passages. N'affirme pas ce qu'ils n'établissent pas, ou propose d'ouvrir un ticket.`;
