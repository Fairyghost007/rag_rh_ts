// Synchroniser le dossier Drive de Kalyo dans le miroir corpus/drive/, que l'ingestion traite comme le reste
// du corpus. Pendant une question, Rhéa n'appelle jamais Drive : elle cherche dans son index.
// Le repère du journal des changements est pris AVANT la liste complète, pour ne rien manquer pendant le parcours.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AnnuaireDrive, ClientDrive, FichierDrive } from "./api.ts";
import { accesParLesDroits } from "./droits.ts";

export const MIRROIR = "corpus/drive";
export const ETAT_DRIVE = "donnees/drive.json";

export type FichierSuivi = {
  id: string;
  name: string;
  acces: string;
  version: string;
  modifiedTime: string;
  dossier: string;
};
export type EtatDrive = {
  dossier: string;
  jeton: string | null;
  fichiers: Record<string, FichierSuivi>;
  ecartes: Record<string, string>; // id → raison du refus
  dernier: { type: string; date: string; ajoutes: number; modifies: number; retires: number; ecartes: number } | null;
};

export async function lireEtat(fichier = ETAT_DRIVE): Promise<EtatDrive | null> {
  try {
    return JSON.parse(await readFile(fichier, "utf8")) as EtatDrive;
  } catch {
    return null;
  }
}
export const ecrireEtat = async (etat: EtatDrive, fichier = ETAT_DRIVE) => {
  await mkdir(join(fichier, ".."), { recursive: true });
  await writeFile(fichier, `${JSON.stringify(etat, null, 2)}\n`);
};

async function ecrireCopie(fichier: FichierDrive, texte: string, acces: string, dossier: string): Promise<void> {
  await mkdir(MIRROIR, { recursive: true });
  const entete = [
    "---",
    `id: DRV-${fichier.id.toUpperCase()}`,
    `titre: ${JSON.stringify(fichier.name)}`,
    "type: intranet",
    `date_effet: ${fichier.modifiedTime.slice(0, 10)}`,
    `acces: ${acces}`,
    "langue: fr",
    "site: [lyon, nantes]",
    `source_drive: ${fichier.id}`,
    `version: ${fichier.version ?? fichier.modifiedTime}`,
    `dossier: ${dossier}`,
    "---",
    "",
  ].join("\n");
  await writeFile(join(MIRROIR, `DRV-${fichier.id.toUpperCase()}.md`), `${entete}${texte.trim()}\n`);
}

export type BilanDrive = { ajoutes: string[]; modifies: string[]; retires: string[]; ecartes: string[]; jeton: string };

// Synchronisation complète : repère d'abord, puis liste du dossier, puis ménage du miroir
export async function synchroniserTout(client: ClientDrive, annuaire: AnnuaireDrive, dossier: string): Promise<BilanDrive> {
  const etatPrecedent = await lireEtat();
  const etat: EtatDrive = etatPrecedent?.dossier === dossier
    ? etatPrecedent
    : { dossier, jeton: null, fichiers: {}, ecartes: {}, dernier: null };
  etat.jeton ??= await client.jetonDeDepart(); // avant la liste : ce qui change pendant le parcours sera rattrapé
  const accesDu = accesParLesDroits(client, annuaire);
  const bilan: BilanDrive = { ajoutes: [], modifies: [], retires: [], ecartes: [], jeton: etat.jeton };
  const vus = new Set<string>();
  await mkdir(MIRROIR, { recursive: true });

  for (const fichier of await client.lister(dossier)) {
    vus.add(fichier.id);
    const acces = await accesDu(fichier.id);
    if (!acces.niveau) {
      etat.ecartes[fichier.id] = acces.refus ?? "refusé";
      bilan.ecartes.push(`${fichier.name} : ${acces.refus}`);
      continue;
    }
    delete etat.ecartes[fichier.id];
    const version = fichier.version ?? fichier.modifiedTime;
    const avant = etat.fichiers[fichier.id];
    if (avant && avant.version === version && avant.acces === acces.niveau) continue;
    const texte = await client.contenu(fichier.id);
    await ecrireCopie(fichier, texte, acces.niveau, dossier);
    etat.fichiers[fichier.id] = {
      id: fichier.id, name: fichier.name, acces: acces.niveau, version,
      modifiedTime: fichier.modifiedTime, dossier,
    };
    if (avant) bilan.modifies.push(fichier.name);
    else bilan.ajoutes.push(fichier.name);
  }
  // Ménage de ce qui a disparu du dossier ou du miroir
  for (const [id, f] of Object.entries(etat.fichiers)) {
    if (!vus.has(id)) {
      await rm(join(MIRROIR, `DRV-${id.toUpperCase()}.md`), { force: true });
      delete etat.fichiers[id];
      bilan.retires.push(f.name);
    }
  }
  etat.dernier = {
    type: "synchroniser", date: new Date().toISOString(),
    ajoutes: bilan.ajoutes.length, modifies: bilan.modifies.length,
    retires: bilan.retires.length, ecartes: bilan.ecartes.length,
  };
  await ecrireEtat(etat);
  return bilan;
}

// Suivi incrémental : ne relit que ce qui a bougé depuis le repère
export async function suivreChangements(client: ClientDrive, annuaire: AnnuaireDrive, dossier: string): Promise<BilanDrive> {
  const etat = await lireEtat();
  if (!etat || etat.dossier !== dossier || !etat.jeton) throw new Error("Lancez d'abord npm run drive -- synchroniser");
  const accesDu = accesParLesDroits(client, annuaire);
  const { changements, jeton } = await client.changements(etat.jeton);
  const bilan: BilanDrive = { ajoutes: [], modifies: [], retires: [], ecartes: [], jeton };
  for (const c of changements) {
    const avant = etat.fichiers[c.fileId];
    if (c.removed) {
      await rm(join(MIRROIR, `DRV-${c.fileId}.md`), { force: true });
      delete etat.fichiers[c.fileId];
      delete etat.ecartes[c.fileId];
      if (avant) bilan.retires.push(avant.name);
      continue;
    }
    const acces = await accesDu(c.fileId);
    if (!acces.niveau) {
      etat.ecartes[c.fileId] = acces.refus ?? "refusé";
      bilan.ecartes.push(`${c.file?.name ?? c.fileId} : ${acces.refus}`);
      continue;
    }
    delete etat.ecartes[c.fileId];
    const fichier = c.file ?? (await client.lister(dossier)).find((f) => f.id === c.fileId);
    if (!fichier) continue;
    const version = fichier.version ?? fichier.modifiedTime;
    if (avant && avant.version === version && avant.acces === acces.niveau) continue;
    await ecrireCopie(fichier, await client.contenu(c.fileId), acces.niveau, dossier);
    etat.fichiers[c.fileId] = {
      id: fichier.id, name: fichier.name, acces: acces.niveau, version,
      modifiedTime: fichier.modifiedTime, dossier,
    };
    if (avant) bilan.modifies.push(fichier.name);
    else bilan.ajoutes.push(fichier.name);
  }
  etat.jeton = jeton;
  etat.dernier = {
    type: "suivre", date: new Date().toISOString(),
    ajoutes: bilan.ajoutes.length, modifies: bilan.modifies.length,
    retires: bilan.retires.length, ecartes: bilan.ecartes.length,
  };
  await ecrireEtat(etat);
  return bilan;
}
