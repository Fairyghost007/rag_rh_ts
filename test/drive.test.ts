// Tests des sources de l'entreprise : propagation des droits Drive (règle stricte) et synchronisation
// incrémentale depuis un faux Drive local, sans compte Google. Lancement : npm test
import "./env.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClientDrive, type AnnuaireDrive, type Permission } from "../src/sources/drive/api.ts";
import { niveauDesDroits, profilsDu } from "../src/sources/drive/droits.ts";
import { lireEtat, suivreChangements, synchroniserTout } from "../src/sources/drive/synchroniser.ts";

const annuaire: AnnuaireDrive = {
  domaine: "kalyo.example",
  groupes: { salarie: "salaries@kalyo.example", manager: "managers@kalyo.example", rh: "rh@kalyo.example" },
};
const perm = (type: Permission["type"], email?: string, extra: Partial<Permission> = {}): Permission =>
  ({ id: "p", type, role: "reader", emailAddress: email, ...extra });

test("profilsDu traduit chaque type de partage, et ignore les comptes supprimés", () => {
  assert.deepEqual(profilsDu(perm("anyone"), annuaire), ["salarie", "manager", "rh"]);
  assert.deepEqual(profilsDu(perm("domain", undefined, { domain: "kalyo.example" }), annuaire), ["salarie", "manager", "rh"]);
  assert.deepEqual(profilsDu(perm("domain", undefined, { domain: "autre.example" }), annuaire), []);
  assert.deepEqual(profilsDu(perm("group", "managers@kalyo.example"), annuaire), ["manager"]);
  assert.deepEqual(profilsDu(perm("group", "salaries@kalyo.example"), annuaire), ["salarie", "manager", "rh"]);
  assert.deepEqual(profilsDu(perm("user", "une.personne@kalyo.example"), annuaire), []);
  assert.deepEqual(profilsDu(perm("anyone", undefined, { deleted: true }), annuaire), []);
});

test("niveauDesDroits ne jamais ouvrir plus que Drive (refus par défaut)", () => {
  assert.equal(niveauDesDroits([perm("group", "salaries@kalyo.example")], annuaire).niveau, "tous");
  assert.equal(niveauDesDroits([perm("anyone")], annuaire).niveau, "tous");
  assert.equal(niveauDesDroits([perm("group", "managers@kalyo.example"), perm("group", "rh@kalyo.example")], annuaire).niveau, "manager");
  assert.equal(niveauDesDroits([perm("group", "rh@kalyo.example")], annuaire).niveau, "rh");
  // Les managers seuls : niveau manager ouvrirait au RH, niveau rh cacherait les managers → refus
  assert.match(niveauDesDroits([perm("group", "managers@kalyo.example")], annuaire).refus ?? "", /manager seulement/);
  assert.match(niveauDesDroits([perm("user", "une.personne@kalyo.example")], annuaire).refus ?? "", /aucun groupe/);
});

test("synchronisation complète puis suivi des changements sur un faux Drive", async () => {
  let version = "1";
  let jeton = 1;
  const changements: { fileId: string; time: string; file: object }[] = [];
  const serveur = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const json = (o: unknown) => void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(o));
    if (url.pathname === "/files" && url.searchParams.get("q")?.includes("kalyo-rh")) {
      return json({ files: [{ id: "d1", name: "Guide nouveaux arrivants", mimeType: "text/markdown", modifiedTime: "2026-10-01T00:00:00Z", version }] });
    }
    if (url.pathname === "/changes/startPageToken") return json({ startPageToken: String(jeton) });
    if (url.pathname === "/changes") return json({ changes: changements, newStartPageToken: String(jeton + 1) });
    if (url.pathname === "/files/d1/permissions") return json({ permissions: [perm("group", "salaries@kalyo.example")] });
    if (url.pathname === "/files/d1/export") return void res.writeHead(200, { "Content-Type": "text/markdown" }).end(`# Guide\n\nVersion ${version}.`);
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => serveur.listen(0, "127.0.0.1", r));
  const dossier = await mkdtemp(join(tmpdir(), "drive-"));
  const copieMiroir = join(dossier, "corpus", "drive");
  const etatFichier = join(dossier, "donnees", "drive.json");
  const client = new ClientDrive(`http://127.0.0.1:${(serveur.address() as AddressInfo).port}`);
  try {
    // Le synchroniseur écrit dans corpus/drive et donnees/drive.json relatifs au cwd : on s'y place le temps du test
    const cwd = process.cwd();
    process.chdir(dossier);
    try {
      const b1 = await synchroniserTout(client, annuaire, "kalyo-rh");
      assert.deepEqual(b1.ajoutes, ["Guide nouveaux arrivants"]);
      assert.equal(b1.jeton, "1");
      assert.equal((await lireEtat(etatFichier))?.fichiers.d1.acces, "tous");
      const md = await readFile(join(copieMiroir, "DRV-d1.md"), "utf8");
      assert.match(md, /acces: tous/);
      assert.match(md, /Version 1\./);
      assert.equal((await synchroniserTout(client, annuaire, "kalyo-rh")).ajoutes.length, 0); // inchangé

      // Un collègue modifie le document dans Drive
      version = "2";
      changements.push({ fileId: "d1", time: "2026-10-05T00:00:00Z", file: { id: "d1", name: "Guide nouveaux arrivants", mimeType: "text/markdown", modifiedTime: "2026-10-05T00:00:00Z", version } });
      jeton = 2;
      const b2 = await suivreChangements(client, annuaire, "kalyo-rh");
      assert.deepEqual(b2.modifies, ["Guide nouveaux arrivants"]);
      assert.equal(b2.jeton, "3");
      assert.match(await readFile(join(copieMiroir, "DRV-d1.md"), "utf8"), /Version 2\./);
    } finally {
      process.chdir(cwd);
    }
  } finally {
    serveur.close();
    await rm(dossier, { recursive: true, force: true });
  }
});
