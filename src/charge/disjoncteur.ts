// Le disjoncteur (circuit breaker) : après plusieurs échecs du fournisseur, on cesse de l'appeler pendant
// un délai de repos, puis on laisse un essai pour voir s'il est revenu.
export const duFournisseur = (erreur: unknown): boolean => {
  const statut = (erreur as { status?: number; statusCode?: number })?.status ?? (erreur as { statusCode?: number })?.statusCode;
  if (statut === 402 || statut === 408 || statut === 429 || (statut !== undefined && statut >= 500)) return true;
  if (statut === 400 && /(?:plafond|credit|quota|spending|billing)/i.test(String((erreur as Error)?.message))) return true;
  return statut === undefined; // erreur réseau, sans statut HTTP
};

export class Disjoncteur {
  #echecs = 0;
  #ouvertJusqua = 0;
  #essaiEnCours = false;
  readonly seuil: number;
  readonly reposMs: number;
  readonly maintenant: () => number;

  constructor(seuil = 5, reposMs = 30_000, maintenant: () => number = () => Date.now()) {
    this.seuil = seuil;
    this.reposMs = reposMs;
    this.maintenant = maintenant;
  }

  get etat(): "ferme" | "ouvert" | "demi-ouvert" {
    if (this.maintenant() < this.#ouvertJusqua) return "ouvert";
    if (this.#essaiEnCours) return "demi-ouvert";
    return "ferme";
  }

  async appeler<T>(fn: () => Promise<T>): Promise<T> {
    if (this.etat === "ouvert") throw new Error("Fournisseur temporairement écarté (disjoncteur ouvert)");
    const demiOuvert = this.etat === "demi-ouvert";
    if (demiOuvert) this.#essaiEnCours = true;
    try {
      const resultat = await fn();
      this.#echecs = 0;
      this.#ouvertJusqua = 0;
      return resultat;
    } catch (erreur) {
      if (duFournisseur(erreur)) {
        this.#echecs++;
        if (demiOuvert || this.#echecs >= this.seuil) this.#ouvertJusqua = this.maintenant() + this.reposMs;
      }
      throw erreur;
    } finally {
      this.#essaiEnCours = false;
    }
  }
}
