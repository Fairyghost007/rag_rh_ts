// Le travailleur : le processus qui fait les tâches lentes de la file (src/taches/file.ts), sans faire attendre
// le serveur. Ctrl+C : il finit sa tâche en cours, puis s'arrête.
// Lancement : npm run travailleur
import { spawn } from "node:child_process";
import { pool } from "../db.ts";
import { echec,prendre, terminer, type Tache } from "../taches/file.ts";

let arret = false;
process.on("SIGINT", () => (arret = true));
process.on("SIGTERM", () => (arret = true));

function executerCommande(args: string[]): Promise<void> {
  return new Promise((resoudre, rejeter) => {
    const enfant = spawn(process.execPath, ["--env-file=.env", ...args], { stdio: "inherit" });
    enfant.on("error", rejeter);
    enfant.on("close", (code) =>
      code === 0 ? resoudre() : rejeter(new Error(`commande ${args.join(" ")} : code ${code}`)),
    );
  });
}

function commandeDe(tache: Tache): string[] {
  const args = tache.arguments;
  if (tache.nom === "reindexer") return ["node_modules/.bin/tsx", "src/outils/ingest.ts"];
  if (tache.nom === "effacer") {
    const document = String(args.document ?? "");
    if (!/^[A-Z0-9-]+$/.test(document)) throw new Error("identifiant de document invalide");
    return ["node_modules/.bin/tsx", "src/outils/effacer.ts", document, "--motif", String(args.motif ?? "demande d'effacement (article 17 du RGPD)")];
  }
  throw new Error(`tâche inconnue : ${tache.nom}`);
}

async function faire(tache: Tache): Promise<void> {
  console.log(`Tâche #${tache.id} : ${tache.nom} ${JSON.stringify(tache.arguments)}`);
  try {
    if (tache.nom === "reindexer") {
      await executerCommande(["node_modules/.bin/tsx", "src/outils/ingest.ts"]);
      await executerCommande(["node_modules/.bin/tsx", "src/outils/decouper.ts"]);
      await executerCommande(["node_modules/.bin/tsx", "src/outils/indexer.ts"]);
    } else if (tache.nom === "drive" || tache.nom === "gmail") {
      await executerCommande(["node_modules/.bin/tsx", "src/outils/drive.ts", "suivre"]);
      await executerCommande(["node_modules/.bin/tsx", "src/outils/gmail.ts", "preparer"]);
    } else {
      await executerCommande(commandeDe(tache));
    }
    await terminer(pool, tache.id);
    console.log(`Tâche #${tache.id} terminée`);
  } catch (erreur) {
    await echec(pool, tache.id, (erreur as Error).message);
    console.error(`Tâche #${tache.id} en échec : ${(erreur as Error).message}`);
  }
}

console.log("Le travailleur attend des tâches (npm run tache -- reindexer)");
try {
  while (!arret) {
    const tache = await prendre(pool);
    if (tache) await faire(tache);
    else await new Promise((r) => setTimeout(r, 1000));
  }
} finally {
  await pool.end();
}
