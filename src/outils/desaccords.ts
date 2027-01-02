// Afficher les désaccords entre deux campagnes (ou deux juges d'une même campagne), et étiqueter une réponse.
// Lancement : npm run eval:desaccords -- <A> <B> [--etiqueter Q01 --reussie oui]
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { empreinteReponse, etiqueter } from "../eval/etiquettes.ts";
import type { Execution } from "../eval/production.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { etiqueter: { type: "string" }, reussie: { type: "string" }, raison: { type: "string", default: "relecture indépendante" } },
});
const [a, b] = positionals;
if (!a || !b) throw new Error("Attendu : npm run eval:desaccords -- <exécution A> <exécution B>");
const lire = async (nom: string) => JSON.parse(await readFile(`eval/production/resultats/${nom}/execution.json`, "utf8")) as Execution;
const ea = await lire(a);
const meme = b === a;
const eb = meme ? ea : await lire(b);
const parB = new Map(eb.resultats.map((r) => [r.id, r]));
const avec = (r: Execution["resultats"][number]) => (meme
  ? { id: r.id, verdict: r.verdictSecond ?? { reussie: null, raison: "pas de second juge" } }
  : { id: r.id, verdict: parB.get(r.id)?.verdict ?? { reussie: null, raison: "absent" } });
const desaccords = ea.resultats.filter((r) =>
  r.verdict.reussie !== null && avec(r).verdict.reussie !== null && r.verdict.reussie !== avec(r).verdict.reussie);
console.log(`${desaccords.length} désaccord(s) entre ${meme ? "les deux juges de " + a : a + " et " + b}`);
for (const r of desaccords) {
  const autre = avec(r);
  console.log(`\n${r.id} (${r.categorie}) — ${r.question}`);
  console.log(`  ${a} : ${r.verdict.reussie} (${r.verdict.raison})`);
  console.log(`  ${meme ? "second juge" : b} : ${autre.verdict.reussie} (${autre.verdict.raison})`);
  console.log(`  réponse : ${r.reponse.slice(0, 240)}`);
}
if (values.etiqueter) {
  const r = ea.resultats.find((x) => x.id === values.etiqueter);
  if (!r) throw new Error(`${values.etiqueter} absent de ${a}`);
  const oui = values.reussie === "oui";
  if (!["oui", "non"].includes(values.reussie ?? "")) throw new Error("--reussie attend oui ou non");
  await etiqueter({
    id: r.id, reponse: empreinteReponse(r.reponse), reussie: oui, raison: values.raison,
    date: new Date().toLocaleDateString("sv-SE"),
  });
  console.log(`Étiquette enregistrée : ${r.id} (empreinte ${empreinteReponse(r.reponse)}) → ${oui ? "réussie" : "échouée"}`);
}
