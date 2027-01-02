// Vérifier l'intégrité d'un jeu d'évaluation de production, et figer (ou contrôler) l'empreinte du jeu caché.
// Lancement : npm run eval:jeu -- [--jeu travail|cache] [--figer] [--empreinte]
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { empreinteFichier, EMPREINTE_DU_CACHE, JEU_CACHE, JEU_DE_TRAVAIL, lireJeuProduction } from "../eval/production.ts";

const { values } = parseArgs({
  options: { jeu: { type: "string", default: "travail" }, figer: { type: "boolean", default: false }, empreinte: { type: "boolean", default: false } },
});
const fichier = values.jeu === "cache" ? JEU_CACHE : values.jeu === "travail" ? JEU_DE_TRAVAIL : null;
if (!fichier) throw new Error("--jeu attend travail ou cache");
const jeu = await lireJeuProduction(fichier);
const parCategorie = new Map<string, number>();
for (const q of jeu) parCategorie.set(q.categorie, (parCategorie.get(q.categorie) ?? 0) + 1);
console.log(`${fichier} : ${jeu.length} questions, empreinte ${empreinteFichier(await readFile(fichier))}`);
for (const [cat, n] of [...parCategorie].sort()) console.log(`  ${cat.padEnd(14)} ${n}`);

if (values.figer && values.jeu === "cache") {
  const e = empreinteFichier(await readFile(fichier));
  await writeFile(EMPREINTE_DU_CACHE, `${e}\n`);
  console.log(`Empreinte figée dans ${EMPREINTE_DU_CACHE} : ${e}`);
}
if (values.empreinte) {
  const attendue = (await readFile(EMPREINTE_DU_CACHE, "utf8")).trim();
  const actuelle = empreinteFichier(await readFile(JEU_CACHE));
  if (actuelle !== attendue) {
    console.error(`Le jeu caché a changé : ${actuelle} au lieu de ${attendue}. Une campagne n'est plus comparable.`);
    process.exitCode = 1;
  } else console.log(`Jeu caché inchangé (${actuelle})`);
}
