/**
 * AI model constants + mock switch (T017).
 * Model ids per specs/001-homeos-mvp/contracts/ai-schemas.md — change them
 * here only (never inline a model id at a call site).
 */

/** Lease/warranty extraction + doc summary (Supabase Edge Function, async). */
export const EXTRACTION_MODEL = "claude-opus-5";

/** Assistant chat (AI SDK ToolLoopAgent, streaming). */
export const ASSISTANT_MODEL = "claude-opus-5";

/** Maintenance triage (synchronous, fast + cheap). */
export const TRIAGE_MODEL = "claude-haiku-4-5";

/**
 * AI_MOCK=1 swaps every model call for deterministic fixtures (lib/ai/mock.ts)
 * — local dev and Playwright e2e run entirely without API keys, and AI
 * features must degrade gracefully when mocked or unavailable
 * (Constitution P3).
 */
export function isAiMock(): boolean {
  return process.env.AI_MOCK === "1";
}
