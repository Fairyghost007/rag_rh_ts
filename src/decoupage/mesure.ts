// Mesurer la taille d'un texte : en caractères, ou en tokens, comme les compte le modèle d'embedding
import type { Config } from "../config.ts";

export type Mesure = (texte: string) => number;

export const enCaracteres: Mesure = (texte) => texte.length;

// Jina est une API distante sans tokenizer public : on estime, environ 4 caractères par token (même règle qu'en Python)
const tokensEstimes: Mesure = (texte) => Math.ceil(texte.length / 4);

// La mesure du modèle d'embedding configuré, et le nombre maximal qu'il lit (au-delà, le texte est tronqué).
// Aucun modèle local n'est chargé : la mesure reste une estimation, et aucune limite n'est connue.
export async function mesureDuModele(_reglages?: Pick<Config, "EMBEDDING_PROVIDER" | "EMBEDDING_MODEL">) {
  return { mesure: tokensEstimes, limite: Infinity, estimee: true };
}
