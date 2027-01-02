// Dimensionner un jeu d'évaluation : ce qu'un score prouve selon le nombre de questions, et la chance qu'a une
// Rhéa d'un taux d'échec donné de franchir une barrière. Ni base, ni modèle.
// Lancement : npm run eval:taille -- [--questions 62,160,240,300] [--echecs 0,1,2,3] [--barriere 3/160]
import { parseArgs } from "node:util";
import { auPlus, borneDesEchecs, mcNemar, regleDeTrois } from "../eval/statistiques.ts";

const { values } = parseArgs({
  options: {
    questions: { type: "string", default: "40,62,160,240,300" },
    echecs: { type: "string", default: "0,1,2,3" },
    barriere: { type: "string", default: "3/160" },
    taux: { type: "string", default: "0.2,0.5,1,2,3,5" },
  },
});
const entiers = (texte: string) => texte.split(",").map((t) => Number(t.trim()));
const tailles = entiers(values.questions);
const echecs = entiers(values.echecs);
const barriere = /^(\d+)\/(\d+)$/.exec(values.barriere);
const taux = values.taux.split(",").map((t) => Number(t.trim()) / 100);
if (![...tailles, ...echecs].every((n) => Number.isInteger(n) && n >= 0) || !barriere) {
  throw new Error("Attendu : --questions et --echecs en entiers séparés par des virgules, --barriere k/n");
}
const pourcent = (x: number) => `${(100 * x).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

console.log("Taux d'échec réel au plus (95 %, unilatéral, Clopper-Pearson), selon les échecs observés");
console.log(`${"questions".padEnd(11)}${echecs.map((k) => `${k} échec${k > 1 ? "s" : ""}`.padStart(12)).join("")}`);
for (const n of tailles) {
  console.log(`${String(n).padEnd(11)}${echecs.map((k) => (k < n ? pourcent(borneDesEchecs(k, n)) : "—").padStart(12)).join("")}`);
}
const [k, n] = [Number(barriere[1]), Number(barriere[2])];
console.log(`\nChance de franchir la barrière « au plus ${k} échec${k > 1 ? "s" : ""} sur ${n} » selon le taux réel :`);
for (const p of taux) console.log(` ${pourcent(p).padStart(7)} d'échecs réels : ${pourcent(auPlus(k, n, p))}`);
const gains = Array.from({ length: 30 }, (_, i) => i + 1).find((g) => mcNemar(g, 0) <= 0.05);
console.log(`\nSans aucune perte, il faut au moins ${gains} gains pour prouver un progrès (McNemar p <= 0,05)`);
console.log(`Règle de trois : sans échec sur ${n} questions, au plus ${pourcent(regleDeTrois(n))} d'échecs réels`);
