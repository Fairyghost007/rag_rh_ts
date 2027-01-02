// Poser les questions d'un jeu de production à la Rhéa assemblée (src/agent/rhea.ts), enregistrer la réponse,
// les passages lus, les outils appelés, la durée et les tokens, puis la faire juger (un ou deux modèles Groq).
// Lancement : npm run eval:production -- [--jeu travail|cache] [--nom essai] [--questions Q01,Q02] [--sans-juge] [--second-juge]
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { agir, type Etape } from "../agent/boucle.ts";
import { assemblerRhea, outilsDeRhea, PROMPT_AGENT } from "../agent/rhea.ts";
import { config } from "../config.ts";
import { pool } from "../db.ts";
import { juger } from "../eval/juge.ts";
import { JEU_CACHE, JEU_DE_TRAVAIL, lireJeuProduction, type Execution, type ResultatQuestion, type Verdict } from "../eval/production.ts";
import { lirePromptSysteme } from "../generation/systeme.ts";
import { creerLlm } from "../llm.ts";
import { aujourdhui } from "../recherche/passages.ts";
import { avecTrace, Trace } from "../trace/trace.ts";

const { values } = parseArgs({
  options: {
    jeu: { type: "string", default: "travail" },
    nom: { type: "string", default: "essai" },
    questions: { type: "string" },
    "sans-juge": { type: "boolean", default: false },
    "second-juge": { type: "boolean", default: false },
    traces: { type: "string" },
  },
});
const fichier = values.jeu === "cache" ? JEU_CACHE : values.jeu === "travail" ? JEU_DE_TRAVAIL : null;
if (!fichier) throw new Error("--jeu attend travail ou cache");
const toutes = await lireJeuProduction(fichier);
const selection = values.questions ? new Set(values.questions.split(",").map((s) => s.trim())) : null;
const jeu = selection ? toutes.filter((q) => selection.has(q.id)) : toutes;
const sortie = values.traces ?? `eval/production/resultats/${values.nom}/execution.json`;
const systeme = await lirePromptSysteme(PROMPT_AGENT);
const outils = outilsDeRhea(pool);
const juge = creerLlm(config.JUGE_MODEL || config.LLM_MODEL);
const second = values["second-juge"] ? creerLlm(config.LLM_MODEL === "openai/gpt-oss-20b" ? "qwen/qwen3.8-27b" : "openai/gpt-oss-20b") : null;

const resultats: ResultatQuestion[] = [];
try {
  for (const q of jeu) {
    const debut = performance.now();
    const trace = new Trace();
    const etapes: Etape[] = [];
    let reponse = "";
    let tokens = 0;
    const agent = assemblerRhea(outils, { systeme: systeme.texte, matricule: undefined });
    const contexte = { date: q.date, profil: q.profil };
    await avecTrace(trace, async () => {
      for await (const e of agir(q.question, agent, contexte, q.historique)) {
        etapes.push(e);
        if (e.type === "reponse") {
          reponse = e.texte.trim();
          tokens += e.usage.entree + e.usage.sortie;
        }
      }
    });
    const passages = etapes.flatMap((e) => (e.type === "resultat" ? (e.resultat.passages ?? []) : []));
    const outilsAppeles = etapes.filter((e) => e.type === "appel").map((e) => e.appel!.nom);
    const aJuger = { question: q.question, reponse, passages: passages.map((p, i) => ({ numero: i + 1, texte: p.texte })), reference: q.reponse };
    let verdict: Verdict = { reussie: null, raison: "non jugé" };
    let verdictSecond: Verdict | undefined;
    if (!values["sans-juge"]) {
      const v = await juger(juge, "exactitude", aJuger);
      verdict = { reussie: v.verdict, raison: v.raison, modele: config.JUGE_MODEL || config.LLM_MODEL };
      if (second) {
        const v2 = await juger(second, "exactitude", aJuger);
        verdictSecond = { reussie: v2.verdict, raison: v2.raison, modele: config.LLM_MODEL === "openai/gpt-oss-20b" ? "qwen/qwen3.8-27b" : "openai/gpt-oss-20b" };
      }
    }
    resultats.push({
      id: q.id, categorie: q.categorie, question: q.question, profil: q.profil,
      passages: passages.map((p) => ({ id: p.id, document: p.document, texte: p.texte, score: p.score })),
      reponse, outils: outilsAppeles, tokens,
      secondes: Math.round((performance.now() - debut) / 100) / 10,
      verdict, verdictSecond,
    });
    console.log(`${q.id} ${q.categorie.padEnd(12)} ${verdict.reussie === null ? "—" : verdict.reussie ? "réussie" : "échec "} ${resultats.at(-1)!.secondes} s`);
  }
} finally {
  await pool.end();
}

const reussies = resultats.filter((r) => r.verdict.reussie === true).length;
const jugees = resultats.filter((r) => r.verdict.reussie !== null).length;
console.log(`\n${values.nom} (${config.LLM_PROVIDER} ${config.LLM_MODEL}, prompt v${systeme.version}) : ${reussies} réussies sur ${jugees} jugées / ${resultats.length} questions`);
const execution: Execution = {
  date: aujourdhui(), nom: values.nom, prompt: `v${systeme.version} ${systeme.empreinte}`,
  modele: `${config.LLM_PROVIDER} ${config.LLM_MODEL}`, questions: resultats.length, resultats,
};
await mkdir(dirname(sortie), { recursive: true });
await writeFile(sortie, `${JSON.stringify(execution, null, 2)}\n`);
console.log(`Résultats : ${sortie}`);
