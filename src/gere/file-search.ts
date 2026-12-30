// Répondre avec l'outil file_search de Gemini : le modèle cherche lui-même dans le store, lit les passages trouvés et
// répond en citant les fichiers. Une seule requête, là où Rhéa enchaîne recherche, prompt augmenté et génération.
import { geminiFetch } from "./client.ts";
import type { Usage } from "../llm.ts";
import type { Echange } from "../recherche/conversation.ts";
import { avecReprises } from "../repris.ts";

const MAX_TOKENS = 4096;

export type ReglagesFileSearch = {
  k: number; // topK : les passages rendus au modèle
  filtre?: string; // filtre sur les customMetadata
};

export type Demande = {
  systeme: string;
  question: string;
  date: string;
  historique?: Echange[];
  store: string; // fileSearchStores/…
  filtres?: string;
};
export type PassageTrouve = { document: string; score: number; texte: string };
export type Citation = { document: string; index: number }; // index : position dans le texte où insérer la citation
export type ReponseFileSearch = {
  texte: string;
  citations: Citation[];
  passages: PassageTrouve[];
  recherches: number;
  usage: Usage;
};

export type ReponseGemini = {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    groundingMetadata?: {
      groundingChunks?: {
        retrievedContext?: {
          uri?: string;
          title?: string;
          text?: string;
          customMetadata?: { key?: string; stringValue?: string; numericValue?: number }[];
        };
      }[];
      groundingSupports?: {
        segment?: { text?: string; startIndex?: number; endIndex?: number };
        groundingChunkIndices?: number[];
      }[];
    };
  }[];
  usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number };
};

// Construire la requête Gemini : un seul outil file_search, la date du jour, l'historique puis la question
export function corpsGemini(demande: Demande, reglages: ReglagesFileSearch) {
  return {
    systemInstruction: { parts: [{ text: demande.systeme }] },
    contents: [
      ...(demande.historique ?? []).flatMap((e): object[] => [
        { role: "user", parts: [{ text: e.question }] },
        { role: "model", parts: [{ text: e.reponse }] },
      ]),
      { role: "user", parts: [{ text: `Date du jour : ${demande.date}\n\nQuestion : ${demande.question}` }] },
    ],
    tools: [
      {
        fileSearch: {
          fileSearchStoreNames: [demande.store],
          topK: reglages.k,
          ...((demande.filtres ?? reglages.filtre) && { metadataFilter: demande.filtres ?? reglages.filtre }),
        },
      },
    ],
    generationConfig: { temperature: 0, maxOutputTokens: MAX_TOKENS },
  };
}

// Une réponse Gemini : le texte, les passages cités (groundingChunks), les positions des citations (groundingSupports)
export function lireReponseGemini(reponse: ReponseGemini): ReponseFileSearch {
  const candidat = reponse.candidates?.[0];
  const texte = (candidat?.content?.parts ?? []).map((p) => p.text ?? "").join("");
  const grounding = candidat?.groundingMetadata;
  const passages: PassageTrouve[] = (grounding?.groundingChunks ?? []).map((c) => {
    const contexte = c.retrievedContext;
    const texte = contexte?.text ?? "";
    // Le titre est parfois l'identifiant interne du fichier ; l'en-tête <!-- ID · type · … --> écrit par npm run textes
    // donne le vrai document de Kalyo, celui que connaissent les juges et les citations de Rhéa
    const enTete = /^<!--\s*([A-Z][A-Z0-9-]*)\s*·/.exec(texte.trim())?.[1];
    const meta = (contexte?.customMetadata ?? []).find((m: { key?: string }) => m.key === "document")?.stringValue;
    const titre = (contexte?.title ?? contexte?.uri ?? "?").replace(/\.md$/, "").split("/").at(-1) ?? "?";
    return {
      document: enTete ?? meta ?? (/^[A-Z][A-Z0-9-]*$/.test(titre) ? titre : "?"),
      score: 0, // Gemini File Search ne rend pas de score de similarité
      texte,
    };
  });
  const citations: Citation[] = (grounding?.groundingSupports ?? []).flatMap((s) =>
    [...new Set(s.groundingChunkIndices ?? [])]
      .filter((i) => passages[i])
      .map((i) => ({ document: passages[i].document, index: s.segment?.startIndex ?? texte.length })),
  );
  const u = reponse.usageMetadata;
  return {
    texte,
    citations,
    passages,
    recherches: citations.length > 0 ? 1 : 0,
    usage: {
      entree: u?.promptTokenCount ?? 0,
      enCache: u?.cachedContentTokenCount ?? 0,
      sortie: u?.candidatesTokenCount ?? 0,
    },
  };
}

export async function repondreAvecFileSearch(
  base: string,
  cle: string,
  modele: string,
  demande: Demande,
  reglages: ReglagesFileSearch,
): Promise<ReponseFileSearch> {
  const reponse = await avecReprises(() =>
    geminiFetch(base, cle, `models/${modele}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpsGemini(demande, reglages)),
    }).then((r) => r.json() as Promise<ReponseGemini>),
  );
  return lireReponseGemini(reponse);
}

// Insérer les citations dans le texte, comme les sources de Rhéa, au niveau du document ([POL-TT-02])
export function avecCitations(texte: string, citations: Citation[]): string {
  const parPosition = new Map<number, Set<string>>();
  for (const c of citations) parPosition.set(c.index, (parPosition.get(c.index) ?? new Set()).add(c.document));
  let resultat = texte;
  // De la fin vers le début : une insertion ne décale pas les positions qui restent à traiter
  for (const [index, documents] of [...parPosition].sort(([a], [b]) => b - a)) {
    const marques = [...documents].map((d) => `[${d}]`).join("");
    resultat = resultat.slice(0, index) + marques + resultat.slice(index);
  }
  return resultat;
}
