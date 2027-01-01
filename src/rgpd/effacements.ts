// Le registre des effacements : les documents effacés à la demande d'une personne (droit à l'effacement, article 17
// du RGPD) ou parce que leur durée de conservation est passée. Il ne garde que l'identifiant, la date et le motif :
// la trace d'une décision, pas la preuve que l'effacement est allé au bout. L'ingestion l'applique : un document encore
// présent à la source mais inscrit au registre ne revient pas dans l'index.
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import type { Base } from "../stockage/base.ts";

export const Effacement = z.strictObject({
  id: z.string().regex(/^[A-Z0-9-]+$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  motif: z.string().min(5),
});
export type Effacement = z.infer<typeof Effacement>;
export const REGISTRE = "effacements.json";

export async function lireEffacements(chemin = REGISTRE): Promise<Effacement[]> {
  let texte: string;
  try {
    texte = await readFile(chemin, "utf8");
  } catch (erreur) {
    if ((erreur as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw erreur;
  }
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch (erreur) {
    throw new SyntaxError(`${chemin} illisible : ${(erreur as Error).message}`);
  }
  const lu = z.array(Effacement).safeParse(brut);
  if (!lu.success) throw new SyntaxError(`${chemin} illisible :\n${z.prettifyError(lu.error)}`);
  return lu.data;
}

// Inscrire un effacement ; un document déjà inscrit ne l'est pas deux fois
export async function inscrire(effacement: Effacement, chemin = REGISTRE): Promise<boolean> {
  const registre = await lireEffacements(chemin);
  if (registre.some((e) => e.id === effacement.id)) return false;
  await writeFile(chemin, `${JSON.stringify([...registre, effacement], null, 2)}\n`);
  return true;
}

// Retirer d'un fichier JSONL les lignes d'un document ; renvoie le nombre de lignes retirées
export async function retirerDuJsonl(chemin: string, document: string): Promise<number> {
  let lignes: string[];
  try {
    lignes = (await readFile(chemin, "utf8")).split("\n").filter(Boolean);
  } catch {
    return 0;
  }
  const garder = lignes.filter((ligne) => {
    const { id, document: doc } = JSON.parse(ligne) as { id: string; document?: string };
    return (doc ?? id) !== document;
  });
  if (garder.length < lignes.length) await writeFile(chemin, garder.map((l) => `${l}\n`).join(""));
  return lignes.length - garder.length;
}

// Les chunks du document, supprimés de la table. Un DELETE laisse l'ancienne version dans le fichier de la table :
// npm run effacer lance ensuite VACUUM (FULL, ANALYZE), qui le réécrit sans les lignes supprimées
export async function effacerDeLaBase(base: Base, document: string): Promise<string[]> {
  const { rows } = await base.query<{ id: string }>("DELETE FROM chunks WHERE document = $1 RETURNING id", [document]);
  return rows.map((r) => r.id).sort();
}
