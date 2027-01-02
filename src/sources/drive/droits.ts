// Propager les droits de Google Drive vers les niveaux d'accès de Rhéa (tous, manager, rh).
// Une seule règle : Rhéa ne montre jamais un document à quelqu'un qui ne pourrait pas le lire dans Drive.
// L'inverse est permis. Quand aucun niveau ne respecte les partages, le fichier est refusé : dans le doute,
// il reste hors de Rhéa. Une fuite ne se rattrape pas, un oubli se rattrape en partageant le fichier.
import type { AnnuaireDrive, ClientDrive, Permission } from "./api.ts";
import { NIVEAUX, PROFILS, type Profil } from "../../recherche/droits.ts";

// Les profils de Rhéa qu'un partage Drive laisse lire. Un compte supprimé ne compte pas.
export function profilsDu(droit: Permission, annuaire: AnnuaireDrive): Profil[] {
  if (droit.deleted) return [];
  if (droit.type === "anyone") return [...PROFILS]; // n'importe qui ayant le lien
  if (droit.type === "domain") {
    return annuaire.domaine && droit.domain?.toLowerCase() === annuaire.domaine.toLowerCase() ? [...PROFILS] : [];
  }
  if (droit.type === "group") {
    const email = droit.emailAddress?.toLowerCase();
    if (!email) return [];
    // Le groupe des salariés contient tout le monde, managers et RH compris
    if (annuaire.groupes.salarie?.toLowerCase() === email) return [...PROFILS];
    return PROFILS.filter((profil) => annuaire.groupes[profil]?.toLowerCase() === email);
  }
  // Une personne seule (dont le propriétaire et le compte de service) n'ouvre aucun profil
  return [];
}

export function niveauDesDroits(droits: Permission[], annuaire: AnnuaireDrive): { niveau?: string; refus?: string } {
  const lecteurs = new Set<Profil>(droits.flatMap((d) => profilsDu(d, annuaire)));
  for (const niveau of ["tous", "manager", "rh"] as const) {
    const profils = PROFILS.filter((profil) => NIVEAUX[profil].includes(niveau));
    if (profils.every((profil) => lecteurs.has(profil))) return { niveau };
  }
  if (lecteurs.size === 0) return { refus: "partagé avec aucun groupe de Kalyo" };
  return { refus: `lu dans Drive par ${[...lecteurs].join(", ")} seulement : aucun niveau de Rhéa ne correspond` };
}

// Le niveau d'un fichier, ou une raison de refus si les droits sont illisibles (403/404) ou inadaptés
export function accesParLesDroits(client: ClientDrive, annuaire: AnnuaireDrive) {
  return async (id: string): Promise<{ niveau?: string; refus?: string }> => {
    let droits: Permission[];
    try {
      droits = await client.droits(id);
    } catch (erreur) {
      const statut = (erreur as { status?: number }).status;
      if (statut === 403 || statut === 404) return { refus: `droits illisibles (${statut})` };
      throw erreur; // quota épuisé ou panne : la synchronisation s'arrête sans rien retirer du miroir
    }
    return niveauDesDroits(droits, annuaire);
  };
}
