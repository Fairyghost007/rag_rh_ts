// Lire les retours des salariés et les brouillons Gmail corrigés, puis étiqueter un cas d'évaluation.
// Lancement : npm run retours [--ret Q01 --reussie oui]
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { etiqueter } from "../eval/etiquettes.ts";
import { empreinteReponse } from "../eval/etiquettes.ts";

const { values } = parseArgs({ options: { ret: { type: "string" }, reussie: { type: "string" }, raison: { type: "string", default: "retour d'un salarié ou correction du service RH" } } });
if (values.ret) {
  if (!["oui", "non"].includes(values.reussie ?? "")) throw new Error("--reussie attend oui ou non");
  const execution = JSON.parse(await readFile("eval/production/resultats/essai-juge/execution.json", "utf8")) as {
    resultats: { id: string; reponse: string }[];
  };
  const r = execution.resultats.find((x) => x.id === values.ret);
  if (!r) throw new Error(`${values.ret} absent de essai-juge`);
  await etiqueter({ id: r.id, reponse: empreinteReponse(r.reponse), reussie: values.reussie === "oui", raison: values.raison, date: new Date().toLocaleDateString("sv-SE") });
  console.log(`Étiquette enregistrée : ${r.id} → ${values.reussie}`);
} else {
  try {
    const gmail = JSON.parse(await readFile("donnees/retours-gmail.json", "utf8")) as { id: string; question: string; brouillon: string; corrige: string }[];
    console.log(`Brouillons Gmail corrigés avant envoi : ${gmail.length}`);
    for (const g of gmail) {
      console.log(`  ${g.id} « ${g.question} »`);
      console.log(`    Rhéa : ${g.brouillon.slice(0, 160)}`);
      console.log(`    RH   : ${g.corrige.slice(0, 160)}`);
    }
  } catch { console.log("Aucun brouillon Gmail corrigé."); }
  console.log("\nAvis des salariés : npm run observer (table retours) ; étiqueter un cas : npm run retours -- --ret Q01 --reussie oui");
}
