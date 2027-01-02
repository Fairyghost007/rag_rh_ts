// Appliquer la règle de barrière (eval/production/barriere.json) aux résultats d'une campagne, sans clé ni modèle.
// Lancement : npm run eval:barriere -- [--nom essai] [--regle eval/production/barriere.json]
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { accordDe, deciderBarriere, Regle, REGLE, type Relus } from "../eval/barriere.ts";
import { empreinteReponse, lireEtiquettes } from "../eval/etiquettes.ts";
import type { Execution } from "../eval/production.ts";

const { values } = parseArgs({ options: { nom: { type: "string", default: "essai" }, regle: { type: "string", default: REGLE } } });
const execution = JSON.parse(await readFile(`eval/production/resultats/${values.nom}/execution.json`, "utf8")) as Execution;
const regle = Regle.parse(JSON.parse(await readFile(values.regle, "utf8")));
// Seules les étiquettes portant sur un désaccord de cette campagne comptent
const desaccords = new Set(
  execution.resultats
    .filter((r) => r.verdict.reussie !== null && r.verdictSecond?.reussie !== null && r.verdict.reussie !== r.verdictSecond?.reussie)
    .map((r) => `${r.id}:${empreinteReponse(r.reponse)}`),
);
const relus: Relus = { reussies: 0, echouees: 0 };
for (const e of await lireEtiquettes()) {
  if (!desaccords.has(`${e.id}:${e.reponse}`)) continue;
  if (e.reussie) relus.reussies++;
  else relus.echouees++;
}

const accord = accordDe(execution.resultats);
const d = deciderBarriere(regle, accord, relus);
console.log(`Campagne ${values.nom} : ${execution.resultats.length} questions`);
console.log(`  accords : ${accord.reussies} réussites, ${accord.echouees} échecs sûrs, ${accord.desaccords} désaccords, ${accord.nonJugees} non jugées`);
console.log(`  règle : au plus ${regle.echecsPermis} échecs, au plus ${regle.nonJugeesPermises} non jugées ; juges ${regle.juges.join(" / ")}`);
console.log(`  décision : ${d.franchie ? "FRANCHIE" : "REFUSÉE"} (${d.echecs} échecs comptés, ${d.aTrancher} désaccords à trancher)`);
if (d.relireUtile) console.log(`  une relecture peut encore changer le verdict : accepter au moins ${d.aAccepter} désaccord(s)`);
if (!d.franchie) process.exitCode = 1;
