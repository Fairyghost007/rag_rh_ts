// Tests de la réponse structurée : la validation par zod, le second essai, et la requête JSON envoyée à Groq.
// Faux client, ni clé ni réseau. Lancement : npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import type Groq from "groq-sdk";
import { CONSIGNE_JSON, repondreAvecGroq } from "../src/generation/groq.ts";
import type { PromptAugmente } from "../src/generation/prompt.ts";
import { repondreEnJson, valider } from "../src/generation/structure.ts";
import type { Resultat } from "../src/recherche/vectorielle.ts";

const passage = (id: string): Resultat => ({ id, document: id.split("#")[0], titres: ["Titre"], texte: "Trois jours par semaine.", score: 0.8 });
const prompt: PromptAugmente = { systeme: "Tu es Rhéa.", utilisateur: "<passages>…</passages>", passages: [passage("FAQ-RH#2")], ecartes: [], question: "Combien ?", date: "2026-10-05" };
const bonne = JSON.stringify({ reponse: "Trois jours [1].", sources: [{ passage: 1, citation: "Trois jours par semaine." }], confiance: "haute" });
const usage = { entree: 100, enCache: 0, sortie: 20 };

test("valider accepte un objet conforme et refuse le reste, avec la raison", () => {
  assert.equal(valider(bonne, 1).ok, true);
  assert.deepEqual(valider("Trois jours.", 1), { ok: false, erreur: "la réponse n'est pas du JSON valide" });
  const sansConfiance = valider(JSON.stringify({ reponse: "Trois jours.", sources: [] }), 1);
  assert.ok(!sansConfiance.ok && sansConfiance.erreur.includes("confiance"));
  const horsPassages = valider(bonne.replace('"passage":1', '"passage":4'), 1);
  assert.ok(!horsPassages.ok && horsPassages.erreur.includes("passage 4 inexistant"));
});

test("repondreEnJson fait un second essai en disant ce qui n'allait pas, et additionne les tokens", async () => {
  const consignes: (string | undefined)[] = [];
  const reponses = ["{ pas du JSON", bonne];
  const resultat = await repondreEnJson(async (consigne) => (consignes.push(consigne), { texte: reponses.shift()!, usage }), 1);
  assert.equal(resultat.essais, 2);
  assert.equal(resultat.reponse.confiance, "haute");
  assert.deepEqual(resultat.usage, { entree: 200, enCache: 0, sortie: 40 });
  assert.equal(consignes[0], undefined);
  assert.match(consignes[1]!, /invalide \(la réponse n'est pas du JSON valide\)/);
});

test("repondreEnJson abandonne après deux réponses invalides", async () => {
  await assert.rejects(repondreEnJson(async () => ({ texte: "{}", usage }), 1), /invalide après deux essais/);
});

test("en JSON, Groq reçoit le mode json_object, le schéma et la consigne du second essai à la fin du message", async () => {
  const requetes: Record<string, any>[] = [];
  const reponse = { choices: [{ message: { content: bonne }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 20 } };
  const client = { chat: { completions: { create: async (r: Record<string, any>) => (requetes.push(r), reponse) } } };
  const { texte } = await repondreAvecGroq(client as unknown as Groq, "modele-test", prompt, { consigne: "Corrige." });
  assert.equal(texte, bonne);
  assert.deepEqual(requetes[0].response_format, { type: "json_object" });
  assert.ok(requetes[0].messages[1].content.includes(CONSIGNE_JSON));
  assert.ok(requetes[0].messages[1].content.endsWith("\n\nCorrige."));
});
