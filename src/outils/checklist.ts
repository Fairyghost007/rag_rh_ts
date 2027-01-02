// La checklist de mise en production : chaque ligne renvoie à une preuve vérifiable (rôle, table, politique,
// barrière, jeu figé, compose sans secret, port fermé). Une ligne en échec fait échouer la commande (code 1).
// Ce qu'aucun programme ne vérifie (information des salariés, analyse d'impact, DPO) reste à valider par un humain.
// Lancement : npm run checklist
import { existsSync, readFileSync } from "node:fs";
import { config } from "../config.ts";
import { cleDuJournal } from "../agent/journal.ts";
import { pool } from "../db.ts";
import { preparerObservations } from "../observabilite/observations.ts";
import { Regle, REGLE } from "../eval/barriere.ts";
import { empreinteFichier, EMPREINTE_DU_CACHE, JEU_CACHE } from "../eval/production.ts";
import { lireIndexation } from "../stockage/schema.ts";
import { etat as etatFile } from "../taches/file.ts";

type Point = { theme: string; nom: string; ok: boolean; preuve: string };
const points: Point[] = [];
const verifier = (theme: string, nom: string, ok: boolean, preuve: string) => points.push({ theme, nom, ok, preuve });

try {
  await preparerObservations(pool); // une checklist qui crée ses tables ne peut pas échouer sur un démarrage neuf
  await cleDuJournal();
  const { rows: roles } = await pool.query<{ rolname: string }>("SELECT rolname FROM pg_roles WHERE rolname IN ('rhea_recherche', 'rhea_lecture')");
  const noms = new Set(roles.map((r) => r.rolname));
  verifier("sécurité", "rôles de lecture", noms.has("rhea_recherche") && noms.has("rhea_lecture"), [...noms].join(", "));

  const { rows: tables } = await pool.query<{ n: string }>(
    "SELECT count(*) AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1)",
    [["chunks", "soldes_visibles", "taches", "observations", "retours", "indexation"]],
  );
  verifier("données", "tables de production", Number(tables[0].n) === 6, `${tables[0].n}/6 tables`);

  const { rows: politiques } = await pool.query<{ tablename: string; policyname: string }>(
    "SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public'",
  );
  const pol = new Set(politiques.map((p) => `${p.tablename}:${p.policyname}`));
  verifier("sécurité", "sécurité par ligne", pol.has("chunks:lecture_par_niveau") && pol.has("soldes:lecture_soldes"),
    [...pol].filter((p) => p.startsWith("chunks:") || p.startsWith("soldes:")).join(", "));

  const indexation = await lireIndexation(pool);
  verifier("données", "index du modèle configuré", !!indexation, indexation?.modele ?? "absent");

  const cache = empreinteFichier(readFileSync(JEU_CACHE));
  const figee = existsSync(EMPREINTE_DU_CACHE) ? readFileSync(EMPREINTE_DU_CACHE, "utf8").trim() : "";
  verifier("qualité", "jeu caché figé", cache === figee, `${cache} vs ${figee}`);

  const regle = Regle.safeParse(JSON.parse(readFileSync(REGLE, "utf8")));
  verifier("qualité", "règle de barrière", regle.success, regle.success ? `au plus ${regle.data.echecsPermis} échecs` : "règle invalide");

  const compose = existsSync("compose.production.yaml") ? readFileSync("compose.production.yaml", "utf8") : "";
  verifier("déploiement", "compose présent et sans secret", compose.length > 0 && !/(?:sk-[A-Za-z0-9]{20,}|POSTGRES_PASSWORD\s*:\s*\S+|GROQ_API_KEY\s*:\s*\S+)/.test(compose),
    compose.length ? `${compose.split("\n").length} lignes` : "absent");
  verifier("déploiement", "aucun port publié", compose.length > 0 && !/^\s*ports\s*:/m.test(compose), "ports non publiés");

  const file = await etatFile(pool);
  verifier("fiabilité", "file de tâches saine", file.echec === 0, `${file.en_attente} en attente, ${file.echec} en échec`);
  verifier("observabilité", "clé du journal présente", existsSync("donnees/journal.cle"), "donnees/journal.cle");
  verifier("configuration", "fournisseur unique Groq", config.LLM_PROVIDER === "groq", config.LLM_MODEL);
} finally {
  await pool.end();
}

const parTheme = new Map<string, Point[]>();
for (const p of points) parTheme.set(p.theme, [...(parTheme.get(p.theme) ?? []), p]);
for (const [theme, liste] of parTheme) {
  console.log(`\n${theme} :`);
  for (const p of liste) console.log(`  ${p.ok ? "OK   " : "ÉCHEC"} ${p.nom.padEnd(28)} ${p.preuve}`);
}
const echecs = points.filter((p) => !p.ok).length;
console.log(`\n${points.length - echecs} OK sur ${points.length} points`);
console.log("À vérifier par un humain : information des salariés, analyse d'impact RGPD, validation du DPO, relecture des tickets et des désaccords de juges.");
if (echecs > 0) process.exitCode = 1;
