// Faux Gmail local pour l'atelier : une boîte du service RH avec des fils étiquetés RH, des brouillons
// préparés par Rhéa et une correction humaine avant envoi. Aucun compte Google requis.
// Commandes sur l'entrée standard : liste | corriger <id> <texte> | quitter
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { port: { type: "string", default: "4556" } } });
const PORT = Number(values.port);

type Fil = {
  id: string;
  sujet: string;
  expediteur: string;
  message: string;
  label: string;
  brouillon: string | null;
  envoye: string | null;
  corrige: boolean;
};
const fils = new Map<string, Fil>([
  ["f-1", { id: "f-1", sujet: "Combien de jours de télétravail par semaine ?", expediteur: "morgane.moreau@kalyo.example",
    message: "Bonjour, j'aimerais confirmer le nombre de jours de télétravail autorisés depuis mars 2026. Merci.",
    label: "RH", brouillon: null, envoye: null, corrige: false }],
  ["f-2", { id: "f-2", sujet: "Délai pour envoyer une note de frais", expediteur: "yanis.boucher@kalyo.example",
    message: "Bonjour, dans quel délai dois-je transmettre ma note de frais après un déplacement ? Merci.",
    label: "RH", brouillon: null, envoye: null, corrige: false }],
]);

const serveur = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const json = (o: unknown, statut = 200) => void res.writeHead(statut, { "Content-Type": "application/json" }).end(JSON.stringify(o));
  if (req.method === "GET" && url.pathname === "/threads") {
    return json({ fils: [...fils.values()].filter((f) => f.label === (url.searchParams.get("label") ?? "RH")) });
  }
  const m = /^\/threads\/([^/]+)\/(draft|send)$/.exec(url.pathname);
  if (m && req.method === "POST") {
    const f = fils.get(m[1]);
    if (!f) return json({ erreur: "fil inconnu" }, 404);
    let corps = "";
    for await (const bout of req as AsyncIterable<Buffer>) corps += bout;
    const donnees = JSON.parse(corps || "{}") as { texte?: string };
    if (m[2] === "draft") {
      f.brouillon = donnees.texte ?? "";
      return json({ fil: f });
    }
    const texte = donnees.texte ?? f.brouillon ?? "";
    f.envoye = texte;
    f.corrige = f.brouillon !== null && texte.trim() !== f.brouillon.trim();
    return json({ fil: f });
  }
  json({ erreur: "inconnu" }, 404);
});
serveur.listen(PORT, "127.0.0.1", () => console.log(`Faux Gmail sur http://127.0.0.1:${PORT} — boîte RH, ${fils.size} fils`));

const rl = createInterface({ input: process.stdin, output: process.stdout });
rl.setPrompt("gmail> ");
rl.prompt();
rl.on("line", (ligne) => {
  const [cmd, id, ...reste] = ligne.trim().split(/\s+/);
  if (cmd === "liste") {
    for (const f of fils.values()) console.log(`  ${f.id} [${f.label}] ${f.sujet}${f.brouillon ? " (brouillon prêt)" : ""}${f.corrige ? " (corrigé avant envoi)" : ""}`);
  } else if (cmd === "corriger" && id && reste.length) {
    const f = fils.get(id);
    if (f) {
      f.envoye = reste.join(" ");
      f.corrige = f.brouillon !== null && f.envoye.trim() !== f.brouillon.trim();
      console.log(`${f.id} : ${f.corrige ? "envoyé, corrigé" : "envoyé tel quel"}`);
    }
  } else if (cmd === "quitter") {
    rl.close();
    serveur.close();
    return;
  } else console.log("Commandes : liste | corriger <f-1> <texte corrigé> | quitter");
  rl.prompt();
});
