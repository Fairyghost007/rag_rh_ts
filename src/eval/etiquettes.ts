// Les étiquettes de référence : la décision humaine sur une réponse précise (identifiant + empreinte du texte),
// pour mesurer la fiabilité d'un juge et trancher ses désaccords. Une étiquette ne s'applique plus si la réponse change.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { z } from "zod";

export const ETIQUETTES = "eval/production/etiquettes.json";

export const Etiquette = z.strictObject({
  id: z.string(),
  reponse: z.string().length(12), // l'empreinte du texte jugé
  reussie: z.boolean(),
  raison: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type Etiquette = z.infer<typeof Etiquette>;

export const empreinteReponse = (texte: string) => createHash("sha256").update(texte).digest("hex").slice(0, 12);

export async function lireEtiquettes(fichier = ETIQUETTES): Promise<Etiquette[]> {
  try {
    return z.array(Etiquette).parse(JSON.parse(await readFile(fichier, "utf8")));
  } catch (erreur) {
    if ((erreur as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw erreur;
  }
}

// Ajouter ou remplacer l'étiquette d'une même réponse (même question, même texte)
export async function etiqueter(etiquette: Etiquette, fichier = ETIQUETTES) {
  const valide = Etiquette.parse(etiquette);
  const liste = (await lireEtiquettes(fichier)).filter((e) => !(e.id === valide.id && e.reponse === valide.reponse));
  liste.push(valide);
  liste.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  await writeFile(fichier, `${JSON.stringify(liste, null, 2)}\n`);
  return liste;
}

// Combien de réponses étiquetées le juge retrouve, et combien il inverse
export function tauxDuJuge(etiquettes: Etiquette[], verdicts: { id: string; reponse: string; reussie: boolean | null }[]) {
  const parCle = new Map(verdicts.map((v) => [`${v.id}:${empreinteReponse(v.reponse)}`, v.reussie]));
  let justes = 0, fausses = 0, nonJugees = 0;
  for (const e of etiquettes) {
    const v = parCle.get(`${e.id}:${e.reponse}`);
    if (v === null || v === undefined) nonJugees++;
    else if (v === e.reussie) justes++;
    else fausses++;
  }
  const total = justes + fausses;
  return { justes, fausses, nonJugees, accord: total ? justes / total : 0 };
}
