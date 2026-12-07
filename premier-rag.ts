import { readFile } from "node:fs/promises";
import Groq from "groq-sdk";

const question =
  process.argv[2] ?? "Combien de jours de télétravail ai-je par semaine ?";

// 1. Charger la FAQ et la découper : un morceau par question-réponse
const faq = await readFile("corpus/faq/faq-rh.md", "utf8");
const morceaux = faq
  .split("\n## ")
  .slice(1)
  .map((bloc) => bloc.trim());

async function vectoriser(
  textes: string[],
  task: "retrieval.passage" | "retrieval.query",
): Promise<number[][]> {
  const res = await fetch("https://api.jina.ai/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.JINA_API_KEY}`,
    },
    body: JSON.stringify({
      model: "jina-embeddings-v3",
      task,
      normalized: true, // vecteurs normalisés : le produit scalaire est un cosinus
      input: textes,
    }),
  });
  if (!res.ok) throw new Error(`Jina ${res.status} : ${await res.text()}`);
  const json = (await res.json()) as { data: { embedding: number[] }[] };
  return json.data.map((d) => d.embedding);
}


// 3. Chercher les trois morceaux les plus proches de la question
const vecteurs = await vectoriser(morceaux, "retrieval.passage");
const [vecteurQuestion] = await vectoriser([question], "retrieval.query");

// Les vecteurs sont normalisés : leur produit scalaire est la similarité cosinus
const similarite = (a: number[], b: number[]) =>
  a.reduce((somme, x, i) => somme + x * b[i], 0);
const meilleurs = morceaux
  .map((texte, i) => ({
    texte,
    score: similarite(vecteurQuestion, vecteurs[i]),
  }))
  .sort((a, b) => b.score - a.score)
  .slice(0, 3);
meilleurs.forEach((m, i) =>
  console.log(`[${i + 1}] ${m.score.toFixed(3)}  ${m.texte.split("\n")[0]}`),
);

// 4. Construire le prompt augmenté
const extraits = meilleurs.map((m, i) => `[${i + 1}] ${m.texte}`).join("\n\n");
const prompt = `Extraits de la FAQ RH :\n\n${extraits}\n\nQuestion : ${question}`;

const client = new Groq();
const reponse = await client.chat.completions.create({
  model: process.env.LLM_MODEL!,
  max_completion_tokens: 4096,
  messages: [
    {
      role: "system",
      content:
        "Tu es Rhéa, l'assistant RH de Kalyo. Réponds uniquement à partir des extraits fournis. " +
        "Cite les extraits utilisés avec leur numéro, par exemple [1]. " +
        "Si les extraits ne permettent pas de répondre, dis-le. " +
        "Réponds en quelques phrases, en texte brut, sans Markdown.",
    },
    { role: "user", content: prompt },
  ],
});
console.log("\n" + reponse.choices[0].message.content);
