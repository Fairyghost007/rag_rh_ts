// Lire une image avec Tesseract en local : pas de modèle de vision dans le cloud ni de service payant (voir AVANCEMENT.md).
// Tesseract reçoit l'image sur stdin et rend le texte reconnu sur stdout ; la langue française vient du paquet
// tesseract-lang (brew install tesseract tesseract-lang). Le texte est ensuite traité comme du texte : transcription
// Markdown relue avant ingestion, ou extraction JSON d'une note de frais contrôlée par le code.
import { spawn } from "node:child_process";

export const langueOcr = () => process.env.OCR_LANGUE || "fra";
export const modeleVision = () => `tesseract ${langueOcr()}`; // Trace dans l'en-tête des transcriptions

export async function lireImage(image: Buffer, { langue = langueOcr(), psm = "3" }: { langue?: string; psm?: string } = {}): Promise<string> {
  // --psm 3 (segmentation automatique) : le mieux sur les formulaires manuscrits de Kalyo ; --psm 6 perd des lignes du tableau
  return new Promise<string>((resoudre, rejeter) => {
    const enfant = spawn(process.env.TESSERACT_BIN || "tesseract", ["stdin", "stdout", "-l", langue, "--psm", psm], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let sortie = "";
    let erreur = "";
    enfant.stdout.setEncoding("utf8");
    enfant.stderr.setEncoding("utf8");
    enfant.stdout.on("data", (morceau: string) => (sortie += morceau));
    enfant.stderr.on("data", (morceau: string) => (erreur += morceau));
    enfant.on("error", rejeter);
    enfant.on("close", (code) =>
      code === 0 ? resoudre(sortie.trim()) : rejeter(new Error(`Tesseract a échoué (code ${code}) : ${erreur.trim()}`)),
    );
    enfant.stdin.end(image);
  });
}

// Le nom du cours, conservé pour les outils qui lisent une image ; ici il n'y a pas de consigne à envoyer au modèle
export const regarder = (image: Buffer): Promise<string> => lireImage(image);
