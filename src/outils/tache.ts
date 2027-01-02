// Inscrire une tâche lente dans la file, ou consulter son état : le serveur ne fait jamais le travail lui-même.
// Lancement : npm run tache -- reindexer
//             npm run tache -- effacer TK-2026-0066 [--motif "demande d'effacement"]
//             npm run tache -- etat
import { parseArgs } from "node:util";
import { pool } from "../db.ts";
import { etat, inscrire } from "../taches/file.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { motif: { type: "string", default: "demande d'effacement (article 17 du RGPD)" } },
});
const [nom, document] = positionals;
try {
  if (nom === "etat") {
    const s = await etat(pool);
    console.log(`File : ${s.en_attente} en attente, ${s.en_cours} en cours, ${s.terminee} terminée(s), ${s.echec} en échec`);
    for (const t of s.recentes) console.log(`  #${t.id} ${t.nom} ${t.statut}${t.erreur ? ` (${t.erreur})` : ""}`);
  } else if (nom === "reindexer") {
    console.log(`Tâche #${await inscrire(pool, "reindexer")} inscrite (le travailleur la prendra)`);
  } else if (nom === "effacer" && document && /^[A-Z0-9-]+$/.test(document)) {
    console.log(`Tâche #${await inscrire(pool, "effacer", { document, motif: values.motif })} inscrite`);
  } else {
    console.error("Attendu : npm run tache -- reindexer | effacer <document> | etat");
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
