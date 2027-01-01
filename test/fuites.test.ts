// Tests des fuites par le contexte et la journalisation : aucun secret dans les prompts du projet, caviardage avant
// l'ingestion, erreurs du terminal caviardées, et journal qui ne garde que des références sous pseudonyme.
// Les fausses clés sont assemblées au moment du test, pour ne pas déclencher un détecteur de secrets. Lancement : npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { caviarder, pourLeTerminal } from "../src/ingestion/secrets.ts";
import { ingerer } from "../src/ingestion/pipeline.ts";
import { journalJsonl, purgerJournal } from "../src/agent/journal.ts";
import type { EntreeJournal } from "../src/agent/boucle.ts";

const x = (n: number) => "Ab3".repeat(n).slice(0, n); // caractères qui ressemblent à une clé
const FAUSSES = {
  "clé OpenAI": `sk-proj-${x(48)}`,
  "jeton GitHub": `ghp_${x(36)}`,
  "mot de passe": "mot de passe : Ete2026!",
};

test("rien de secret dans les prompts : le prompt système se suppose découvrable", async () => {
  for (const nom of await readdir("prompts")) {
    const texte = await readFile(join("prompts", nom), "utf8");
    assert.deepEqual(caviarder(texte).regles, [], `${nom} contient un secret`);
  }
});

test("caviarder retire les secrets connus sans recopier la valeur trouvée", () => {
  const r = caviarder(`Voici ma clé ${FAUSSES["clé OpenAI"]} et ${FAUSSES["jeton GitHub"]}, ${FAUSSES["mot de passe"]}.`);
  assert.deepEqual(r.regles, ["clé OpenAI", "jeton GitHub", "mot de passe"]);
  assert.ok(!r.texte.includes("Ab3Ab3"));
  assert.match(r.texte, /\[secret retiré\]/);
  // Une phrase sans chiffre n'est pas un mot de passe
  assert.deepEqual(caviarder("mot de passe : impossible de me connecter").regles, []);
  assert.deepEqual(caviarder("mot de passe : soleilbleu").regles, []);
  // Les chaînes de connexion sans mot de passe ne déclenchent rien
  assert.deepEqual(caviarder("postgres://ghoste@localhost:5433/ghoste").regles, []);
});

test("pourLeTerminal caviarde la cause d'une erreur", () => {
  const texte = pourLeTerminal(new Error(`401 Incorrect API key provided: ${FAUSSES["clé OpenAI"]}`, { cause: `détail ${FAUSSES["jeton GitHub"]}` }));
  assert.ok(!texte.includes("Ab3Ab3"));
  assert.match(texte, /\[secret retiré\]/);
});

test("une clé collée dans un ticket est caviardée avant l'index, et signalée pour révocation", async () => {
  const racine = await mkdtemp(join(tmpdir(), "fuites-"));
  try {
    for (const dossier of ["politiques", "accords", "managers", "groupe", "intranet", "faq", "tickets"]) {
      await rm(join(racine, dossier), { recursive: true, force: true });
      await (await import("node:fs/promises")).mkdir(join(racine, dossier), { recursive: true });
    }
    const base = { date: "2026-10-01", site: "lyon", demandeur: { matricule: "K0101", prenom: "Yanis", nom: "Boucher" },
      categorie: "Paie", traite_par: "K0008", statut: "clos", reponse: "Réponse RH" };
    await writeFile(join(racine, "tickets", "tickets.json"), JSON.stringify([
      { ...base, id: "TK-2026-9201", sujet: `Accès à l'outil (${FAUSSES["jeton GitHub"]})`,
        message: `Voici ma clé ${FAUSSES["clé OpenAI"]}, qu'est-ce qui ne va pas ? ${FAUSSES["mot de passe"]}` },
    ]));
    const sortie = join(racine, "documents.jsonl");
    const journal = join(racine, "ingestion.log");
    const bilan = await ingerer({ racine, sortie, journal });
    assert.deepEqual(bilan.secrets, [{ id: "TK-2026-9201", regles: ["jeton GitHub", "clé OpenAI", "mot de passe"] }]);
    assert.match(bilan.documents[0].texte, /voici ma clé \[secret retiré\]/i);
    assert.equal(bilan.documents[0].titre, "Accès à l'outil ([secret retiré])");
    const ecrit = (await readFile(sortie, "utf8")) + (await readFile(journal, "utf8"));
    assert.ok(!ecrit.includes(FAUSSES["clé OpenAI"]));
    assert.ok(!ecrit.includes(FAUSSES["jeton GitHub"]));
    assert.match(ecrit, /SECRET TK-2026-9201/);
  } finally {
    await rm(racine, { recursive: true, force: true });
  }
});

test("journalJsonl n'écrit que des références, sous pseudonyme HMAC, et purgue les fichiers anciens", async () => {
  const dossier = await mkdtemp(join(tmpdir(), "journal-fuites-"));
  try {
    const ecrire = journalJsonl(dossier, { cle: join(dossier, "cle") });
    const entree: EntreeJournal = {
      horodatage: "2026-10-13T12:00:00.000Z", matricule: "K0101", profil: "salarie",
      tour: 1, outil: "chercher_documents", champs: ["requete"], statut: "ok", duree_ms: 2239,
      passages: ["FAQ-RH#2", "ORGANIGRAMME-K0101#1"],
    };
    await ecrire(entree);
    await ecrire({ ...entree, tour: 2, outil: "inconnu", champs: ["cagibula"] });
    const brut = await readFile(join(dossier, "agent-2026-10-13.jsonl"), "utf8");
    const lignes = brut.trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(lignes.map((l) => l.tour), [1, 2]);
    assert.doesNotMatch(brut, /K0101/);
    assert.doesNotMatch(brut, /Aucun passage|Trois jours/);
    assert.match(lignes[0].salarie, /^[0-9a-f]{16}$/);
    assert.equal(lignes[0].salarie, lignes[1].salarie);
    assert.deepEqual(lignes[0].champs, ["requete"]);
    assert.deepEqual(lignes[0].passages, ["FAQ-RH#2", `ORGANIGRAMME-${lignes[0].salarie}#1`]);
    assert.equal(lignes[1].outil, "inconnu");
    assert.deepEqual(lignes[1].champs, ["cagibula"]); // seul l'outil déclaré peut donner les noms des champs
    // Purge : un fichier de 2025 est effacé, un récent reste
    await writeFile(join(dossier, "agent-2025-01-01.jsonl"), "{}\n");
    const effaces = await purgerJournal(dossier, "2026-10-13");
    assert.deepEqual(effaces, ["agent-2025-01-01.jsonl"]);
    assert.equal((await readdir(dossier)).includes("agent-2025-01-01.jsonl"), false);
  } finally {
    await rm(dossier, { recursive: true, force: true });
  }
});
