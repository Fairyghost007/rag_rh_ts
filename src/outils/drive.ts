// Synchroniser ou suivre le dossier Drive de Kalyo dans le miroir corpus/drive/.
// Lancement : npm run drive -- synchroniser|suivre|etat [--reindexer]
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ClientDrive, type AnnuaireDrive } from "../sources/drive/api.ts";
import { lireEtat, suivreChangements, synchroniserTout } from "../sources/drive/synchroniser.ts";
import { inscrire } from "../taches/file.ts";
import { pool } from "../db.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { reindexer: { type: "boolean", default: false } },
});
const cmd = positionals[0];
if (!["synchroniser", "suivre", "etat"].includes(cmd ?? "")) {
  console.error("Attendu : npm run drive -- synchroniser|suivre|etat [--reindexer]");
  process.exit(1);
}
const dossier = process.env.DRIVE_DOSSIER ?? "kalyo-rh";
const annuaire: AnnuaireDrive = JSON.parse(await readFile("config/drive.json", "utf8"));
const client = new ClientDrive();

try {
  if (cmd === "etat") {
    const etat = await lireEtat();
    if (!etat) console.log("Aucune synchronisation Drive enregistrée.");
    else {
      console.log(`Drive « ${etat.dossier} » : ${Object.keys(etat.fichiers).length} fichiers suivis, ${Object.keys(etat.ecartes).length} écartés, repère ${etat.jeton}`);
      for (const [id, raison] of Object.entries(etat.ecartes)) console.log(`  Écarté ${id} : ${raison}`);
      if (etat.dernier) console.log(`  Dernier passage (${etat.dernier.type}, ${etat.dernier.date}) : +${etat.dernier.ajoutes}, ~${etat.dernier.modifies}, -${etat.dernier.retires}, ${etat.dernier.ecartes} écarté(s)`);
    }
  } else {
    const bilan = cmd === "synchroniser" ? await synchroniserTout(client, annuaire, dossier) : await suivreChangements(client, annuaire, dossier);
    console.log(`Drive ${cmd} : ${bilan.ajoutes.length} ajouté(s), ${bilan.modifies.length} modifié(s), ${bilan.retires.length} retiré(s), ${bilan.ecartes.length} écarté(s), repère ${bilan.jeton}`);
    for (const e of bilan.ecartes) console.log(`  Écarté : ${e}`);
    if (values.reindexer && (bilan.ajoutes.length || bilan.modifies.length || bilan.retires.length)) {
      console.log(`Tâche #${await inscrire(pool, "reindexer")} inscrite pour le travailleur`);
    }
  }
} finally {
  await pool.end();
}
