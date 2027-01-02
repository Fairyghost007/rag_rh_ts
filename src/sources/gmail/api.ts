// Client HTTP pour la boîte Gmail du service RH (faux Gmail local, ou API Gmail v3 avec GMAIL_ACCESS_TOKEN
// obtenu par OAuth ; aucune clé n'est stockée dans le dépôt).
export type Fil = {
  id: string;
  sujet: string;
  expediteur: string;
  message: string;
  label: string;
  brouillon: string | null;
  envoye: string | null;
  corrige: boolean;
};

export class ClientGmail {
  readonly adresse: string;
  constructor(adresse = process.env.GMAIL_ADRESSE ?? "http://127.0.0.1:4556") {
    this.adresse = adresse.replace(/\/$/, "");
  }
  private async requete(chemin: string, corps?: object): Promise<unknown> {
    const reponse = await fetch(`${this.adresse}/${chemin.replace(/^\//, "")}`, {
      method: corps ? "POST" : "GET",
      headers: {
        ...(process.env.GMAIL_ACCESS_TOKEN && { Authorization: `Bearer ${process.env.GMAIL_ACCESS_TOKEN}` }),
        ...(corps && { "Content-Type": "application/json" }),
      },
      ...(corps && { body: JSON.stringify(corps) }),
    });
    if (!reponse.ok) throw new Error(`Gmail : HTTP ${reponse.status} ${await reponse.text()}`);
    return reponse.json();
  }
  async fils(label = "RH"): Promise<Fil[]> {
    return ((await this.requete(`threads?label=${encodeURIComponent(label)}`)) as { fils: Fil[] }).fils;
  }
  async brouillon(id: string, texte: string): Promise<void> {
    await this.requete(`threads/${id}/draft`, { texte });
  }
  async envoyer(id: string, texte?: string): Promise<Fil> {
    return ((await this.requete(`threads/${id}/send`, texte ? { texte } : {})) as { fil: Fil }).fil;
  }
}
