// Lire une note de frais scannée avec l'OCR local puis un LLM pour remplir les champs, et la contrôler : somme des
// lignes, champs illisibles, plafonds de la politique notes de frais. Une aide à la relecture, pas une validation.
// Lancement : npm run note-de-frais -- corpus/formulaires/NDF-03-K0101-2026-10.jpg [--matricule K0101] [--date 2026-10-17]
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { aujourdhui } from "../recherche/passages.ts";
import { lireImage } from "../vision/regarder.ts";
import { controler, lireNote } from "../vision/note-de-frais.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { matricule: { type: "string" }, date: { type: "string", default: aujourdhui() } },
});
const chemin = positionals[0];
if (!chemin || !/^\d{4}-\d{2}-\d{2}$/.test(values.date) || (values.matricule !== undefined && !/^K\d{4}$/.test(values.matricule))) {
  console.error("Attendu : le chemin d'une image (corpus/formulaires/NDF-03-K0101-2026-10.jpg), --date AAAA-MM-JJ, --matricule K0101");
  process.exit(1);
}
const debut = performance.now();
const texteOcr = await lireImage(await readFile(chemin));
const { note, essais, usage } = await lireNote(texteOcr);
const montant = (n: number | null) => (n === null ? "illisible" : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }));
console.log(`OCR + lecture (${((performance.now() - debut) / 1000).toFixed(1)} s, ${essais} essai(s), ${usage.entree + usage.sortie} tokens) : ${note.prenom ?? "?"} ${note.nom ?? "?"} (${note.matricule ?? "matricule illisible"}), ${note.objet ?? "objet illisible"}`);
for (const l of note.lignes) console.log(`  ${l.date ?? "date ?"}  ${(l.nature ?? "?").padEnd(10)} ${(l.detail ?? "").padEnd(28)} ${montant(l.montant)}`);
console.log(`  Total écrit : ${montant(note.total)}`);
const controles = controler(note, { date: values.date, matricule: values.matricule });
console.log(controles.length === 0 ? "\nContrôles : rien à signaler." : "\nContrôles :");
for (const c of controles) console.log(`  [${c.niveau}] ${c.texte}`);
console.log("\nÀ relire sur l'image avant de valider : l'OCR et le LLM peuvent se tromper sur un chiffre manuscrit.");
