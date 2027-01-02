// Lire les observations de production : combien de questions, de réponses sans source, d'abstentions,
// de retours des salariés, et l'évolution par jour. Les questions et les salariés ne sont jamais stockés en clair.
// Lancement : npm run observer -- [--jours 30] [--purger]
import { parseArgs } from "node:util";
import { pool } from "../db.ts";
import { lireObservations, purgerObservations } from "../observabilite/observations.ts";

const { values } = parseArgs({ options: { jours: { type: "string", default: "30" }, purger: { type: "boolean", default: false } } });
const jours = Number(values.jours);
if (!Number.isInteger(jours) || jours < 1) throw new Error("--jours attend un entier positif");
try {
  if (values.purger) console.log(`${await purgerObservations(pool, 184)} observation(s) ancienne(s) effacée(s)`);
  const o = await lireObservations(pool, jours);
  console.log(`Observations des ${jours} derniers jours :`);
  console.log(`  ${o.questions} questions, ${o.sans_source} sans source, ${o.abstentions} abstentions`);
  console.log(`  ${o.retours} retours des salariés${o.note_moyenne !== null ? `, note moyenne ${o.note_moyenne.toFixed(1)}/5` : ""}`);
  for (const j of o.par_jour) {
    console.log(`  ${j.jour} : ${j.questions} questions, ${j.sans_source} sans source, ` +
      `${j.tokens_entree} tokens en entrée, ${j.tokens_sortie} en sortie, ${j.secondes_moy} s en moyenne`);
  }
} finally {
  await pool.end();
}
