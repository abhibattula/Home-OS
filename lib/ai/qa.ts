/**
 * Grounded document Q&A (T047) — the model half of
 * POST /api/documents/[id]/qa.
 *
 * Two paths, one contract: the answer is drawn from this document's text or
 * it is `NOT_IN_DOCUMENT`. The route decides who may ask (RLS); this file
 * decides what may be said.
 *
 * The mock path is not a stub — it is a real, if simple, retriever: it scores
 * the document's passages against the question's keywords and answers with the
 * best-matching sentence, or refuses when nothing matches. That means
 * `AI_MOCK=1` exercises the same "grounded or nothing" behaviour the live path
 * promises, which is what makes the Playwright run meaningful without a key
 * (Constitution P3).
 */
import Anthropic from "@anthropic-ai/sdk";

import { ASSISTANT_MODEL, isAiMock } from "@/lib/ai/models";
import { buildQaUser, NOT_IN_DOCUMENT, QA_SYSTEM } from "@/lib/ai/prompts/qa";

/**
 * Thinking is on by default on this model and `max_tokens` caps thinking plus
 * the visible answer, so a two-sentence reply still needs real headroom.
 */
const MAX_TOKENS = 4000;

export interface DocumentQaInput {
  title: string;
  /** documents.extracted_text — the passages the extraction worker kept. */
  extractedText: string | null;
  /** documents.ai_summary — present for summarised documents. */
  aiSummary: string | null;
  question: string;
}

export interface DocumentQaResult {
  answer: string;
  /** False when the answer is the "not in this document" sentence. */
  grounded: boolean;
  /** Model id, or "mock" when the fixtures answered. */
  model: string;
}

/** Everything the model is allowed to read, or "" when the doc has no text. */
function documentText(input: DocumentQaInput): string {
  return [input.extractedText, input.aiSummary]
    .map((part) => part?.trim() ?? "")
    .filter((part) => part !== "")
    .join("\n\n");
}

// ---------------------------------------------------------------------------
// Mock retriever
// ---------------------------------------------------------------------------

/** Words too common to distinguish one passage from another. */
const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "but", "if", "of", "to", "in", "on", "for",
  "with", "at", "by", "from", "is", "are", "was", "were", "be", "been", "am",
  "do", "does", "did", "how", "what", "when", "where", "which", "who", "whom",
  "why", "can", "could", "should", "would", "will", "shall", "may", "might",
  "my", "our", "your", "their", "its", "it", "this", "that", "these", "those",
  "there", "here", "much", "many", "any", "some", "about", "into", "than",
  "then", "not", "no", "yes", "have", "has", "had", "get", "got", "tell",
  "me", "i", "you", "we", "they",
]);

/** Words, with the punctuation that matters to money and dates kept. */
function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9$/. -]/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^[.$-]+|[.$-]+$/g, ""))
    .filter((word) => word !== "");
}

/**
 * Enough stemming to connect "Can I smoke here?" to "Smoking is strictly
 * prohibited" and no more. A real retriever would do better; this one only has
 * to be honest about what it did and did not find.
 */
function stem(word: string): string {
  return word.length > 4 ? word.replace(/(ing|ed|es|s)$/, "") : word;
}

function keywords(question: string): string[] {
  return [
    ...new Set(
      tokens(question).filter(
        (word) => word.length >= 3 && !STOP_WORDS.has(word),
      ),
    ),
  ];
}

/** Passages, in document order: blank-line blocks, then long lines. */
function passages(text: string): string[] {
  return text
    .split(/\n{2,}|\n(?=[-*•])/)
    .map((passage) => passage.replace(/\s+/g, " ").trim())
    .filter((passage) => passage.length > 0);
}

/**
 * A passage's score: how many of the question's keywords it contains, with a
 * point for each shared number so "what is the rent" finds "$1,850.00" and
 * "when does it end" finds "August 31, 2027".
 */
function score(passage: string, words: string[]): number {
  const haystack = passage.toLowerCase();
  const stems = [...new Set(tokens(passage).map(stem))];

  let hits = 0;
  for (const word of words) {
    const root = stem(word);
    const matched =
      haystack.includes(word) ||
      stems.includes(root) ||
      (root.length >= 4 &&
        stems.some(
          (candidate) =>
            candidate.startsWith(root) ||
            (candidate.length >= 4 && root.startsWith(candidate)),
        ));
    if (matched) hits += 1;
  }
  return hits;
}

/**
 * Deterministic grounded answer for `AI_MOCK=1`: the best-matching passages,
 * quoted, or the "not in this document" sentence when nothing matches.
 */
export function mockDocumentAnswer(input: DocumentQaInput): DocumentQaResult {
  const text = documentText(input);
  const words = keywords(input.question);
  const ranked = passages(text)
    .map((passage) => ({ passage, hits: score(passage, words) }))
    .filter((entry) => entry.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 2);

  if (words.length === 0 || ranked.length === 0) {
    return { answer: NOT_IN_DOCUMENT, grounded: false, model: "mock" };
  }

  const quotes = ranked.map((entry) => `“${entry.passage}”`).join(" It also says ");
  return {
    answer: `The document says ${quotes}.`,
    grounded: true,
    model: "mock",
  };
}

// ---------------------------------------------------------------------------
// Live path
// ---------------------------------------------------------------------------

interface ModelTextBlock {
  type: string;
  text?: string;
}

async function askModel(input: DocumentQaInput): Promise<DocumentQaResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
  if (apiKey === "") {
    throw new Error(
      "ANTHROPIC_API_KEY is not set (set AI_MOCK=1 to answer from the document text directly).",
    );
  }

  const client = new Anthropic({ apiKey });
  const response = await client.messages.create({
    model: ASSISTANT_MODEL,
    max_tokens: MAX_TOKENS,
    system: QA_SYSTEM,
    messages: [
      {
        role: "user",
        content: buildQaUser({
          title: input.title,
          summary: input.aiSummary,
          text: documentText(input),
          question: input.question,
        }),
      },
    ],
  });

  // A safety classifier can decline; that arrives as a normal 200 with an
  // empty content array, so it must be checked before reading blocks.
  if (response.stop_reason === "refusal") {
    throw new Error("The model declined to answer that question.");
  }

  const answer = (response.content as ModelTextBlock[])
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("")
    .trim();

  if (answer === "") {
    throw new Error("The model returned an empty answer.");
  }

  return {
    answer,
    grounded: !answer.startsWith(NOT_IN_DOCUMENT),
    model: response.model ?? ASSISTANT_MODEL,
  };
}

/**
 * Answer a question about one document. Throws when the model call fails —
 * the route turns that into a 502 and the document stays exactly as it was.
 */
export async function answerDocumentQuestion(
  input: DocumentQaInput,
): Promise<DocumentQaResult> {
  if (documentText(input).trim() === "") {
    return {
      answer:
        "There is no readable text on file for this document yet, so there is nothing to answer from.",
      grounded: false,
      model: isAiMock() ? "mock" : ASSISTANT_MODEL,
    };
  }

  return isAiMock() ? mockDocumentAnswer(input) : await askModel(input);
}
