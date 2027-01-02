// Faux Drive local pour l'atelier : répond comme l'API Drive v3 (fichiers, permissions, contenu, changements)
// sans aucun compte Google. Le dossier affiché au démarrage est à mettre dans DRIVE_DOSSIER.
// Commandes sur l'entrée standard : modifier <id> | partager <id> <groupe|aucun> | quitter
import { createServer } from "node:http";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { port: { type: "string", default: "4555" } } });
const PORT = Number(values.port);
const DOSSIER = "kalyo-rh";
const GROUPE_SALARIES = "salaries@kalyo.example";
const GROUPE_MANAGERS = "managers@kalyo.example";
const GROUPE_RH = "rh@kalyo.example";

type Fichier = { id: string; name: string; mimeType: string; modifiedTime: string; version: string; texte: string; groupes: string[] };
const fichiers = new Map<string, Fichier>([
  ["drv-001", {
    id: "drv-001", name: "Guide d'accueil des nouveaux arrivants", mimeType: "application/vnd.google-apps.document",
    modifiedTime: "2026-10-01T09:00:00Z", version: "1",
    texte: "# Guide d'accueil des nouveaux arrivants\n\nBienvenue chez Kalyo ! Le premier jour, retrouvez votre badge à l'accueil et votre ordinateur auprès de l'équipe informatique. Votre manager vous présente l'équipe et les outils RH avant midi.",
    groupes: [GROUPE_SALARIES],
  }],
  ["drv-002", {
    id: "drv-002", name: "Politique de parrainage des nouveaux arrivants", mimeType: "application/vnd.google-apps.document",
    modifiedTime: "2026-10-02T10:00:00Z", version: "1",
    texte: "# Politique de parrainage\n\nChaque nouveau salarié se voit attribuer un parrain ou une marraine parmi les salariés volontaires, pour une durée de trois mois. Le parrain accompagne la prise en main des outils et des équipes.",
    groupes: [GROUPE_SALARIES],
  }],
  ["drv-003", {
    id: "drv-003", name: "Barème des primes de cooptation (managers)", mimeType: "application/vnd.google-apps.document",
    modifiedTime: "2026-10-03T11:00:00Z", version: "1",
    texte: "# Barème des primes de cooptation\n\nRéservé aux managers et au service RH : la prime de cooptation est de 800 € par candidat embauché et confirmé après la période d'essai.",
    groupes: [GROUPE_MANAGERS, GROUPE_RH],
  }],
  ["drv-004", {
    id: "drv-004", name: "Note interne confidentielle (RH seul)", mimeType: "application/vnd.google-apps.document",
    modifiedTime: "2026-10-04T12:00:00Z", version: "1",
    texte: "# Note interne confidentielle\n\nRéservée au service RH : préparation des entretiens annuels 2027.",
    groupes: [GROUPE_RH],
  }],
]);
let jeton = 1;
const journaux: { fileId: string; removed?: boolean; time: string; file?: object }[] = [];

function fiche(f: Fichier) {
  return { id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime, parents: [DOSSIER], version: f.version };
}
function permissions(f: Fichier) {
  return [
    ...f.groupes.map((email, i) => ({ id: `p-${i}`, type: "group", role: "reader", emailAddress: email })),
    { id: "owner", type: "user", role: "owner", emailAddress: "rhea-drive@kalyo.iam.gserviceaccount.com" },
  ];
}

const serveur = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const p = url.pathname;
  const json = (o: unknown) => void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(o));
  if (p === "/files" && url.searchParams.get("q")?.includes(DOSSIER)) return json({ files: [...fichiers.values()].map(fiche) });
  if (p === "/changes/startPageToken") return json({ startPageToken: String(jeton) });
  if (p === "/changes") {
    const depuis = Number(url.searchParams.get("pageToken") ?? 1);
    const nouveaux = journaux.filter((_, i) => i + 1 >= depuis);
    return json({ changes: nouveaux, newStartPageToken: String(jeton + 1) });
  }
  const m = /^\/files\/([^/]+)(\/permissions|\/export)?$/.exec(p);
  if (m) {
    const f = fichiers.get(m[1]);
    if (!f) return void res.writeHead(404).end("not found");
    if (m[2] === "/permissions") return json({ permissions: permissions(f) });
    if (m[2] === "/export") return void res.writeHead(200, { "Content-Type": "text/markdown" }).end(f.texte);
    return json(fiche(f));
  }
  res.writeHead(404).end("not found");
});
serveur.listen(PORT, "127.0.0.1", () => console.log(`Faux Drive sur http://127.0.0.1:${PORT} — dossier « ${DOSSIER} » (identifiant : ${DOSSIER})`));

import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin, output: process.stdout });
rl.setPrompt("drive> ");
rl.prompt();
rl.on("line", (ligne) => {
  const [cmd, id, arg] = ligne.trim().split(/\s+/);
  const f = fichiers.get(id);
  if (cmd === "modifier" && f) {
    f.version = String(Number(f.version) + 1);
    f.modifiedTime = new Date().toISOString();
    f.texte += "\n\nMise à jour du " + f.modifiedTime.slice(0, 10) + ".";
    journaux.push({ fileId: id, time: f.modifiedTime, file: fiche(f) });
    jeton++;
    console.log(`${f.name} modifié (version ${f.version})`);
  } else if (cmd === "partager" && f) {
    f.groupes = arg === "aucun" ? [] : [arg];
    f.version = String(Number(f.version) + 1);
    f.modifiedTime = new Date().toISOString();
    journaux.push({ fileId: id, time: f.modifiedTime, file: fiche(f) });
    jeton++;
    console.log(`${f.name} partagé avec ${f.groupes.join(", ") || "personne"}`);
  } else if (cmd === "quitter") {
    rl.close();
    serveur.close();
    return;
  } else console.log("Commandes : modifier <drv-001> | partager <drv-001> <salaries@kalyo.example|aucun> | quitter");
  rl.prompt();
});
