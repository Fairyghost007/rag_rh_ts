// Limiter le nombre de questions traitées en même temps, et le nombre de questions en attente : au-delà,
// le serveur répond 503 sans lancer un appel LLM de plus.
export class Limiteur {
  #enCours = 0;
  #file: { resoudre: () => void; refuser: (erreur: Error) => void }[] = [];
  readonly simultanees: number;
  readonly enAttente: number;

  constructor(simultanees: number, enAttente: number) {
    this.simultanees = simultanees;
    this.enAttente = enAttente;
  }

  get occupation() {
    return { enCours: this.#enCours, enAttente: this.#file.length, simultanees: this.simultanees, enAttenteMax: this.enAttente };
  }

  async entrer(): Promise<() => void> {
    if (this.#enCours < this.simultanees) {
      this.#enCours++;
      return this.sortie;
    }
    if (this.#file.length >= this.enAttente) throw new Error("Trop de questions en attente");
    await new Promise<void>((resoudre, refuser) => this.#file.push({ resoudre, refuser }));
    this.#enCours++;
    return this.sortie;
  }

  private sortie = () => {
    this.#enCours--;
    const suivant = this.#file.shift();
    if (suivant) suivant.resoudre();
  };

  refuserAttente(raison: string) {
    for (const attente of this.#file.splice(0)) attente.refuser(new Error(raison));
  }
}
