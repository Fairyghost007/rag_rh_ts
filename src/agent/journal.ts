// Le journal de l'agent : une ligne JSON par appel d'outil, dans journal/agent-AAAA-MM-JJ.jsonl. Un journal est
// souvent moins bien protégé que la base : il ne garde donc que des références, jamais de copies.
// - le salarié par un pseudonyme (un HMAC du matricule), pas son matricule ; la clé est rangée ailleurs
// - le nom des arguments déclarés par l'outil, pas leur valeur (une requête peut contenir un nom ou un secret)
// - les identifiants des passages rendus, pas leur texte
// Et il ne vit pas plus longtemps que sa finalité, détecter un abus ou comprendre un incident (184 jours, six mois au moins,
// recommandation CNIL). Le dossier reste exclu de Git.
import { createHmac, randomBytes } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { EntreeJournal } from "./boucle.ts";

export const RETENTION_JOURS = 184;
export const CLE_DU_JOURNAL = "donnees/journal.cle";

// La clé du pseudonyme : 32 octets aléatoires, créés au premier usage, lisibles par son seul propriétaire.
// Sans elle, impossible de recalculer le pseudonyme d'un matricule connu : un simple SHA-256 se retrouverait en
// essayant les 180 matricules de l'annuaire. En production, la clé vient d'un gestionnaire de secrets.
export async function cleDuJournal(chemin = CLE_DU_JOURNAL): Promise<Buffer> {
  let texte: string;
  try {
    texte = await readFile(chemin, "utf8");
  } catch (erreur) {
    if ((erreur as NodeJS.ErrnoException).code !== "ENOENT") throw erreur;
    const cle = randomBytes(32);
    await mkdir(dirname(chemin), { recursive: true });
    await writeFile(chemin, `${cle.toString("hex")}\n`, { mode: 0o600, flag: "wx" }).catch(async (e: NodeJS.ErrnoException) => {
      if (e.code !== "EEXIST") throw e;
    });
    return cle;
  }
  if (!/^[0-9a-f]{64}$/i.test(texte.trim())) throw new Error(`${chemin} : 64 caractères hexadécimaux attendus pour la clé`);
  return Buffer.from(texte.trim(), "hex");
}

// Le pseudonyme d'un matricule : toujours le même avec la même clé, pour suivre une série d'appels sans savoir qui
export const pseudonyme = (matricule: string, cle: Buffer) =>
  createHmac("sha256", cle).update(matricule).digest("hex").slice(0, 16);

// Effacer les fichiers du journal plus vieux que la durée de conservation
export async function purgerJournal(dossier: string, aujourdhui: string, jours = RETENTION_JOURS): Promise<string[]> {
  const limite = new Date(Date.parse(aujourdhui) - jours * 86_400_000).toISOString().slice(0, 10);
  const effaces = (await readdir(dossier).catch(() => [] as string[]))
    .filter((nom) => /^agent-\d{4}-\d{2}-\d{2}\.jsonl$/.test(nom) && nom.slice(6, 16) < limite)
    .sort();
  for (const nom of effaces) await rm(join(dossier, nom));
  return effaces;
}

export function journalJsonl(dossier = "journal", { cle = CLE_DU_JOURNAL, jours = RETENTION_JOURS } = {}) {
  let pret: Promise<Buffer> | undefined;
  return async (entree: EntreeJournal) => {
    // Au premier appel : purge des fichiers trop anciens, puis lecture de la clé
    pret ??= purgerJournal(dossier, entree.horodatage.slice(0, 10), jours).then(() => cleDuJournal(cle));
    const secret = await pret;
    const { horodatage, matricule, ...reste } = entree;
    // Une référence peut porter un matricule (la fiche d'organigramme ORGANIGRAMME-K0006#1) : on le remplace aussi
    const sansMatricule = (texte: string) => texte.replace(/\bK\d{4}\b/g, (m) => pseudonyme(m, secret));
    const ligne = {
      horodatage,
      salarie: matricule ? pseudonyme(matricule, secret) : null,
      ...reste,
      passages: reste.passages.map(sansMatricule),
    };
    await mkdir(dossier, { recursive: true });
    // Un fichier par jour ; JSON.stringify protège contre une injection de journal par retour à la ligne
    await appendFile(join(dossier, `agent-${horodatage.slice(0, 10)}.jsonl`), `${JSON.stringify(ligne)}\n`);
  };
}
