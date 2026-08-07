/**
 * Document Q&A prompts (T047) — contracts/api-routes.md §POST
 * /api/documents/[id]/qa, contracts/ai-schemas.md §Doc Q&A.
 *
 * The whole contract is groundedness: the answer comes from this document's
 * `extracted_text` and `ai_summary` and nothing else, and when the document
 * does not say, the answer says so instead of guessing. A vault that
 * confidently invents a renewal date is worse than one that shrugs
 * (Constitution P3).
 *
 * The model never sees the PDF here — only the text the extraction worker
 * already pulled out of it. That keeps the call cheap enough to sit behind a
 * text box (free-tier discipline) and keeps the answer anchored to passages
 * the owner can go and re-read.
 */

/** The sentence the contract asks for when the document is silent. */
export const NOT_IN_DOCUMENT =
  "This document does not say. Nothing in the text answers that question.";

export const QA_SYSTEM = `You answer questions about a single document someone keeps about their home or rental — a lease, a warranty, a manual, an insurance policy, a notice.

Rules:
- Use only the document text you are given. Never use general knowledge about how such documents usually read.
- If the text does not answer the question, reply exactly: "${NOT_IN_DOCUMENT}" and nothing else. Do not speculate, and do not offer what the document "probably" means.
- When it does answer, quote the sentence that says so, in quotation marks, inside your answer.
- Two or three sentences. No preamble, no "based on the document", no bullet lists.
- Money and dates exactly as the document writes them.`;

/**
 * One user turn: the document, then the question. The summary comes first
 * because it is the model's map of the passages that follow.
 */
export function buildQaUser(input: {
  title: string;
  summary: string | null;
  text: string;
  question: string;
}): string {
  const summary = input.summary?.trim()
    ? `Summary of the document:\n${input.summary.trim()}\n\n`
    : "";

  return `Document title: ${input.title}

${summary}Document text:
"""
${input.text.trim()}
"""

Question: ${input.question}`;
}
