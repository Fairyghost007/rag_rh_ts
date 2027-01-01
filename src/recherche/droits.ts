// Qui peut lire quoi. Chaque document porte un niveau d'accès, sa métadonnée acces ; chaque salarié a
// un profil, sa colonne role dans l'annuaire (la table salaries) : salarie, manager ou rh.
// Le profil donne les niveaux qu'il peut lire. Le tri se fait avant le LLM : une consigne dans le prompt
// ne garantit jamais qu'un modèle taira ce qu'il a lu. Deux barrières : le filtre de la recherche
// (vectorielle.ts) et la sécurité par ligne de PostgreSQL sur la table chunks.
import type { Base } from "../stockage/base.ts";

export const PROFILS = ["salarie", "manager", "rh"] as const;
export type Profil = (typeof PROFILS)[number];

export const NIVEAUX: Record<Profil, string[]> = {
  salarie: ["tous"],
  manager: ["tous", "manager"],
  rh: ["tous", "manager", "rh"],
};

// Le profil d'un salarié, lu dans l'annuaire : jamais une valeur que le client ou le LLM choisit
export async function profilDuSalarie(base: Base, matricule: string): Promise<Profil | null> {
  if (!/^K\d{4}$/.test(matricule)) return null;
  const { rows } = await base.query<{ role: Profil }>("SELECT role FROM salaries WHERE matricule = $1", [matricule]);
  return rows[0]?.role ?? null;
}

// Le profil d'une session en ligne de commande : sans matricule, le plus restreint ; un matricule inconnu arrête tout
export async function profilDeSession(base: Base, matricule: string | undefined): Promise<Profil> {
  if (matricule === undefined) return "salarie";
  const profil = await profilDuSalarie(base, matricule);
  if (!profil) throw new Error(`Aucun salarié n'a le matricule ${matricule} : recherche refusée`);
  return profil;
}

// La seconde barrière, dans la base. Idempotent : npm run indexer la relance à chaque indexation.
// Le rôle rhea_recherche ne lit que les passages dont acces figure dans rhea.niveaux, posé par notre code
// pour une transaction. Ni le propriétaire de la table ni un superutilisateur ne sont concernés.
export const SCHEMA_DROITS = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'rhea_recherche') THEN CREATE ROLE rhea_recherche NOLOGIN; END IF;
END $$;
ALTER TABLE chunks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lecture_par_niveau ON chunks;
CREATE POLICY lecture_par_niveau ON chunks FOR SELECT TO rhea_recherche
USING (acces = ANY (string_to_array(current_setting('rhea.niveaux', true), ',')));
GRANT SELECT ON chunks TO rhea_recherche;
DO $$ BEGIN
  IF to_regclass('indexation') IS NOT NULL THEN GRANT SELECT ON indexation TO rhea_recherche; END IF;
END $$;
`;
export const protegerChunks = (base: Base) => base.query(SCHEMA_DROITS);

export type Client = Base & { release: () => void };
export type Connexions = Base & { connect: () => Promise<Client> };

// Une base qui ne montre que ce qu'un profil peut lire. Chaque requête passe dans une transaction
// READ ONLY isolée, sous le rôle rhea_recherche, avec les niveaux du profil ; ROLLBACK à la fin.
export function basePour(pool: Connexions, profil: Profil): Base {
  const niveaux = NIVEAUX[profil];
  if (!niveaux?.length) throw new Error(`Profil inconnu : ${profil}`);
  return {
    async query<Ligne extends object = Record<string, unknown>>(sql: string, parametres?: unknown[]): Promise<{ rows: Ligne[] }> {
      const client = await pool.connect();
      try {
        await client.query("BEGIN READ ONLY");
        await client.query("SELECT set_config('rhea.niveaux', $1, true)", [niveaux.join(",")]);
        await client.query("SET LOCAL ROLE rhea_recherche");
        return await client.query<Ligne>(sql, parametres);
      } finally {
        await client.query("ROLLBACK").catch(() => {});
        client.release();
      }
    },
  };
}

// Une phrase dans le message du système : elle n'ouvre aucun droit, elle évite que le modèle refuse
// de répondre devant un passage marqué « réservé » que le salarié a le droit de lire.
export const profilConnecte = (profil: Profil) =>
  `Profil du salarié connecté : ${profil}. Il a le droit de lire tout ce que recherchent ses outils, y compris les passages marqués « réservé » s'ils figurent parmi les résultats.`;
