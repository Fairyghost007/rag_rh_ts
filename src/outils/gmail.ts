// Préparer les brouillons de réponse RH dans les fils étiquetés RH, et recueillir les corrections humaines
// comme cas d'évaluation. Lancement : npm run gmail -- preparer|etat
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { agir } from "../agent/boucle.ts";
import { assemblerRhea, outilsDeRhea, PROMPT_AGENT } from "../agent/rhea.ts";
import { pool } from "../db.ts";
import { lirePromptSysteme } from "../generation/systeme.ts";
import { ClientGmail } from "../sources/gmail/api.ts";

const { positionals } = parseArgs({ allowPositionals: true });
const cmd = positionals[0];
if (!["preparer", "etat"].includes(cmd ?? "")) {
  console.error("Attendu : npm run gmail -- preparer|etat");
  process.exit(1);
}
const client = new ClientGmail();
const FICHIER_RETOURS = "donnees/retours-gmail.json";

try {
  const fils = await client.fils();
  if (cmd === "etat") {
    console.log(`Boîte RH : ${fils.length} fil(s) étiquetés RH`);
    for (const f of fils) console.log(`  ${f.id} ${f.sujet} — ${f.brouillon ? "brouillon prêt" : "sans brouillon"}${f.corrige ? " (corrigé avant envoi)" : ""}`);
  } else {
    const systeme = await lirePromptSysteme(PROMPT_AGENT);
    const outils = outilsDeRhea(pool);
    for (const f of fils) {
      if (f.brouillon) continue; // un brouillon déjà préparé n'est pas réécrit
      const agent = assemblerRhea(outils, { systeme: systeme.texte });
      let reponse = "";
      for await (const etape of agir(`${f.sujet}\n\n${f.message}`, agent, { date: new Date().toLocaleDateString("sv-SE"), profil: "salarie" })) {
        if (etape.type === "reponse") reponse = etape.texte;
      }
      await client.brouillon(f.id, reponse);
      console.log(`${f.id} : brouillon préparé (${reponse.length} caractères)`);
    }
    // Les fils corrigés avant envoi deviennent des cas d'évaluation
    const corriges = fils.filter((f) => f.corrige && f.envoye);
    let retour: { id: string; question: string; brouillon: string; corrige: string; date: string }[] = [];
    try {
      retour = JSON.parse(await readFile(FICHIER_RETOURS, "utf8"));
    } catch {}
    const connus = new Set(retour.map((r) => r.id));
    for (const f of corriges) {
      if (connus.has(f.id)) continue;
      retour.push({ id: `GM-${f.id}`, question: f.sujet, brouillon: f.brouillon ?? "", corrige: f.envoye ?? "", date: new Date().toLocaleDateString("sv-SE") });
      console.log(`${f.id} : corrigé avant envoi → proposé comme cas d'évaluation (npm run retours)`);
    }
    await writeFile(FICHIER_RETOURS, `${JSON.stringify(retour, null, 2)}\n`);
  }
} finally {
  await pool.end();
}
