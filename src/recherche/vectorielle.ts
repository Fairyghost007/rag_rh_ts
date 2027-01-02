// Recherche vectorielle dans PostgreSQL : les k chunks les plus proches de la question, filtrés par leurs métadonnées
import pgvector from "pgvector/pg";
import type { Base } from "../stockage/base.ts";
import { enBref, etape, pluriel } from "../trace/trace.ts";

export type Filtres = {
  sites?: string[]; // au moins un de ces sites
  types?: string[]; // politique, accord, faq, intranet ou ticket
  langue?: string; // fr ou en
  enVigueurLe?: string; // une date, AAAA-MM-JJ : seulement les documents qui s'appliquaient ce jour-là
  acces: string[]; // tous, manager ou rh : qui a le droit de lire le document (obligatoire)
};

export type Resultat = { id: string; document: string; titres: string[]; texte: string; score: number };

// Les conditions SQL des filtres, à mettre dans le WHERE. Chaque valeur s'ajoute à valeurs et prend le numéro de
// paramètre suivant : la recherche plein texte partage ces filtres avec la recherche vectorielle
export function conditions(filtres: Filtres, valeurs: unknown[]): string[] {
  if (!Array.isArray(filtres.acces) || filtres.acces.length === 0) throw new Error("Un niveau d'accès est obligatoire dans les filtres");
  const liste: string[] = [];
  const filtrer = (condition: (parametre: string) => string, valeur: unknown) => {
    valeurs.push(valeur);
    liste.push(condition(`$${valeurs.length}`));
  };
  filtrer((p) => `acces = ANY(${p})`, filtres.acces);
  if (filtres.sites?.length) filtrer((p) => `sites && ${p}`, filtres.sites); // && : au moins un site en commun
  if (filtres.types?.length) filtrer((p) => `type = ANY(${p})`, filtres.types);
  if (filtres.langue) filtrer((p) => `langue = ${p}`, filtres.langue);
  // En vigueur à cette date : le document s'applique déjà, et aucun texte plus récent ne l'a encore remplacé
  if (filtres.enVigueurLe) filtrer((p) => `date_effet <= ${p} AND (date_fin IS NULL OR date_fin > ${p})`, filtres.enVigueurLe);
  return liste;
}

// La requête SQL et ses valeurs. Le vecteur de la question est $1, chaque filtre ajoute une condition au WHERE
export function requete(vecteur: number[], k: number, filtres: Filtres) {
  const valeurs: unknown[] = [pgvector.toSql(vecteur)];
  const liste = conditions(filtres, valeurs);
  const where = liste.length > 0 ? `WHERE ${liste.join(" AND ")}` : "";
  // <=> est la distance cosinus : trier sur elle, en ordre croissant, permet à PostgreSQL d'utiliser l'index HNSW
  const sql = `SELECT id, document, titres, texte, 1 - (embedding <=> $1) AS score
    FROM chunks ${where}
    ORDER BY embedding <=> $1
    LIMIT ${Math.trunc(k)}`;
  return { sql, valeurs };
}

export async function chercher(base: Base, vecteur: number[], k: number, filtres: Filtres): Promise<Resultat[]> {
  const { sql, valeurs } = requete(vecteur, k, filtres);
  return etape("recherche-vectorielle", "Recherche vectorielle", async () => (await base.query<Resultat>(sql, valeurs)).rows, (rows) => ({
    resume: rows.length ? `${pluriel(rows.length, "candidat")}, le plus proche à ${rows[0].score.toFixed(3)}` : "aucun candidat",
    details: { k, filtres, candidats: rows.map(enBref) },
  }));
}

// La similarité cosinus de passages donnés par leur identifiant : pour ceux qu'une autre recherche a trouvés
export async function similarites(base: Base, vecteur: number[], ids: string[]): Promise<Resultat[]> {
  if (ids.length === 0) return [];
  const { rows } = await base.query<Resultat>(
    "SELECT id, document, titres, texte, 1 - (embedding <=> $1) AS score FROM chunks WHERE id = ANY($2)",
    [pgvector.toSql(vecteur), ids],
  );
  return rows;
}

// Les vecteurs de passages donnés par leur identifiant : pour comparer les passages entre eux. Le client pg
// les rend en tableaux (pgvector.registerTypes) ; PGlite, en texte « [0.01,-0.02,…] », qui se lit comme du JSON
export async function vecteurs(base: Base, ids: string[]): Promise<Map<string, number[]>> {
  const { rows } = await base.query<{ id: string; embedding: number[] | string }>("SELECT id, embedding FROM chunks WHERE id = ANY($1)", [ids]);
  return new Map(rows.map((r) => [r.id, typeof r.embedding === "string" ? (JSON.parse(r.embedding) as number[]) : r.embedding]));
}
