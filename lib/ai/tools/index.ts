/**
 * The assistant's toolset (T068/T069) — eight reads and four approval-gated
 * writes, exactly the table in contracts/ai-schemas.md §Assistant tools.
 *
 * Both halves execute through the caller's RLS-scoped Supabase client; see the
 * header of read.ts for why that is the security boundary and not a detail.
 *
 * One object, because `convertToModelMessages` and the agent must be handed the
 * SAME ToolSet — the SDK resolves a tool's `toModelOutput` and approval state
 * by name, so a route that passed a subset to one and the whole set to the
 * other would rehydrate a thread differently from how it streamed.
 */
import { readTools } from "./read";
import { writeTools } from "./write";

export { readTools } from "./read";
export { writeTools, APPROVAL_REQUIRED } from "./write";
export type { ReadToolName } from "./read";
export type { WriteToolName } from "./write";

export const assistantTools = {
  ...readTools,
  ...writeTools,
} as const;

export type AssistantTools = typeof assistantTools;
export type AssistantToolName = keyof AssistantTools;
