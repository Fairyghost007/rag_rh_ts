// Client HTTP minimal pour l'API Google Drive v3 (ou le faux Drive local de l'atelier).
// Avec un vrai compte Google : DRIVE_ADRESSE=https://www.googleapis.com/drive/v3,
// GOOGLE_APPLICATION_CREDENTIALS=secrets/drive.json (clé de compte de service, jwt RS256, portée drive.readonly).
// Sans compte : DRIVE_ADRESSE=http://127.0.0.1:4555, aucun secret requis.
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";

export type AnnuaireDrive = { domaine: string; groupes: Record<string, string> };
export type Permission = {
  id: string;
  type: "user" | "group" | "domain" | "anyone";
  role: string;
  emailAddress?: string;
  domain?: string;
  deleted?: boolean;
};
export type FichierDrive = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  parents?: string[];
  version?: string;
};

export class ErreurDrive extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const base64url = (donnees: string | Buffer) => Buffer.from(donnees).toString("base64url");

async function jetonCompteService(chemin: string): Promise<string> {
  const cle = JSON.parse(readFileSync(chemin, "utf8")) as { client_email: string; private_key: string; token_uri?: string };
  const maintenant = Math.floor(Date.now() / 1000);
  const entete = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const corps = base64url(JSON.stringify({
    iss: cle.client_email,
    scope: "https://www.googleapis.com/auth/drive.readonly",
    aud: cle.token_uri ?? "https://oauth2.googleapis.com/token",
    iat: maintenant, exp: maintenant + 3600,
  }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${entete}.${corps}`);
  const jwt = `${entete}.${corps}.${base64url(signer.sign(cle.private_key))}`;
  const reponse = await fetch(cle.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  if (!reponse.ok) throw new ErreurDrive(`OAuth : HTTP ${reponse.status} ${await reponse.text()}`, reponse.status);
  return ((await reponse.json()) as { access_token: string }).access_token;
}

export class ClientDrive {
  readonly adresse: string;
  #jeton: string | undefined;
  constructor(adresse = process.env.DRIVE_ADRESSE ?? "http://127.0.0.1:4555") {
    this.adresse = adresse.replace(/\/$/, "");
  }

  private async requete(chemin: string, params: Record<string, string> = {}): Promise<unknown> {
    if (!this.#jeton && process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      this.#jeton = await jetonCompteService(process.env.GOOGLE_APPLICATION_CREDENTIALS);
    }
    const url = new URL(`${this.adresse}/${chemin.replace(/^\//, "")}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const reponse = await fetch(url, { headers: this.#jeton ? { Authorization: `Bearer ${this.#jeton}` } : {} });
    if (!reponse.ok) throw new ErreurDrive(`Drive : HTTP ${reponse.status} ${await reponse.text()}`, reponse.status);
    return reponse.json();
  }

  async dossier(id: string): Promise<FichierDrive> {
    return (await this.requete(`files/${id}`, { fields: "id,name,mimeType,modifiedTime" })) as FichierDrive;
  }

  // Les fichiers d'un dossier, page par page
  async lister(dossier: string): Promise<FichierDrive[]> {
    const liste: FichierDrive[] = [];
    let page: string | undefined;
    do {
      const lu = (await this.requete("files", {
        q: `'${dossier}' in parents and trashed = false`,
        fields: "nextPageToken,files(id,name,mimeType,modifiedTime,parents)",
        pageSize: "100",
        ...(page && { pageToken: page }),
      })) as { files: FichierDrive[]; nextPageToken?: string };
      liste.push(...lu.files);
      page = lu.nextPageToken;
    } while (page);
    return liste;
  }

  // Les partages d'un fichier, page par page (y compris hérités du dossier)
  async droits(id: string): Promise<Permission[]> {
    const liste: Permission[] = [];
    let page: string | undefined;
    do {
      const lu = (await this.requete(`files/${id}/permissions`, {
        fields: "nextPageToken,permissions(id,type,role,emailAddress,domain,deleted)",
        pageSize: "100",
        ...(page && { pageToken: page }),
      })) as { permissions: Permission[]; nextPageToken?: string };
      liste.push(...lu.permissions);
      page = lu.nextPageToken;
    } while (page);
    return liste;
  }

  // Contenu texte d'un Google Doc ou d'un fichier texte/PDF
  async contenu(id: string): Promise<string> {
    const reponse = await (async () => {
      if (!this.#jeton && process.env.GOOGLE_APPLICATION_CREDENTIALS) this.#jeton = await jetonCompteService(process.env.GOOGLE_APPLICATION_CREDENTIALS);
      const url = new URL(`${this.adresse}/files/${id}/export`);
      url.searchParams.set("mimeType", "text/markdown");
      return fetch(url, { headers: this.#jeton ? { Authorization: `Bearer ${this.#jeton}` } : {} });
    })();
    if (!reponse.ok) throw new ErreurDrive(`Drive export : HTTP ${reponse.status}`, reponse.status);
    return reponse.text();
  }

  // Le repère du journal des changements, à prendre AVANT la synchronisation complète
  async jetonDeDepart(): Promise<string> {
    const lu = (await this.requete("changes/startPageToken")) as { startPageToken: string };
    return lu.startPageToken;
  }

  // Les changements depuis un repère ; le dernier donne newStartPageToken
  async changements(jeton: string): Promise<{ changements: { fileId: string; removed?: boolean; time: string; file?: FichierDrive }[]; jeton: string }> {
    let page: string | undefined = jeton;
    const tous: { fileId: string; removed?: boolean; time: string; file?: FichierDrive }[] = [];
    let suivant = jeton;
    do {
      const lu = (await this.requete("changes", {
        pageToken: page,
        fields: "nextPageToken,newStartPageToken,changes(fileId,removed,time,file(id,name,mimeType,modifiedTime,parents))",
        pageSize: "1000",
        includeRemoved: "true",
      })) as { changes?: typeof tous; nextPageToken?: string; newStartPageToken?: string };
      tous.push(...(lu.changes ?? []));
      page = lu.nextPageToken;
      if (lu.newStartPageToken) suivant = lu.newStartPageToken;
    } while (page);
    return { changements: tous, jeton: suivant };
  }
}
