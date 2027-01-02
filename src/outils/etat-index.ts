// Contrôler la fraîcheur de l'index : compare les chunks calculés (donnees/chunks.jsonl) avec la table chunks,
// et le modèle noté dans la table indexation avec celui de la configuration. Sans changement, n'inscrit rien ;
// sinon, --planifier inscrit une tâche « reindexer » dans la file pour le travailleur.
// Lancement : npm run index:etat -- [--planifier]
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pool } from "../db.ts";
import { nomDuModele } from "../embeddings/fournisseurs.ts";
import { lireIndexation } from "../stockage/schema.ts";
import { inscrire, etat as etatFile } from "../taches/file.ts";

const { values } = parseArgs({ options: { planifier: { type: "boolean", default: false } } });
try {
  const indexation = await lireIndexation(pool);
  const modele = nomDuModele();
  const { rows: db } = await pool.query<{ n: string }>("SELECT count(*) AS n FROM chunks");
  let fichier = 0;
  try {
    fichier = (await readFile("donnees/chunks.jsonl", "utf8")).split("\n").filter(Boolean).length;
  } catch {}
  const conseils: string[] = [];
  if (!indexation) conseils.push("aucune indexation notée : lancez npm run indexer");
  else if (indexation.modele !== modele) conseils.push(`le modèle de l'index (${indexation.modele}) diffère de ${modele} : npm run indexer -- --reconstruire`);
  if (Number(db[0].n) !== fichier) conseils.push(`la base a ${db[0].n} chunks pour ${fichier} dans donnees/chunks.jsonl : réingérer et réindexer`);
  console.log(`Index : ${db[0].n} chunks en base, ${fichier} calculés, modèle ${indexation?.modele ?? "inconnu"} (attendu ${modele})`);
  if (conseils.length === 0) console.log("L'index est à jour : aucune tâche inscrite.");
  else {
    for (const c of conseils) console.log(`  À faire : ${c}`);
    if (values.planifier) {
      const id = await inscrire(pool, "reindexer");
      console.log(`Réindexation inscrite dans la file : tâche ${id} (${(await etatFile(pool)).en_attente} en attente)`);
    }
  }
} finally {
  await pool.end();
}
