/**
 * The assistant agent (T070) — the model half of POST /api/ai/chat.
 *
 * Same two-path shape as lib/ai/qa.ts and lib/ai/triage.ts: `AI_MOCK=1` swaps
 * the token generator for the scripted model in lib/ai/mock.ts and everything
 * else calls ASSISTANT_MODEL. What does NOT change between the two paths is
 * everything that matters — the same ToolLoopAgent, the same twelve tools, the
 * same approval gate, the same RLS-scoped execution — so a mocked run
 * exercises the real product and not a demo of one (Constitution P3).
 *
 * SDK NOTE (verified against the installed packages, not from memory):
 * `ai@6.0.246` exports `ToolLoopAgent`, `stepCountIs` and
 * `createAgentUIStreamResponse`; approval is `needsApproval` on the tool and is
 * enforced by the SDK, which emits the approval request itself for
 * client-executed tools (src/generate-text/is-approval-needed.ts). That matches
 * contracts/ai-schemas.md as written.
 */
import { createAnthropic } from "@ai-sdk/anthropic";
import { ToolLoopAgent, stepCountIs, type InferAgentUIMessage } from "ai";

import { mockAssistantModel } from "@/lib/ai/mock";
import { ASSISTANT_MODEL, isAiMock } from "@/lib/ai/models";
import {
  buildAssistantSystem,
  type AssistantScope,
} from "@/lib/ai/prompts/assistant";
import { assistantTools } from "@/lib/ai/tools";

/**
 * The tool-loop cap (contracts/ai-schemas.md: `stopWhen: stepCountIs(8)`).
 * Eight steps is enough for "which properties do I have → what did I spend →
 * answer" with room to spare, and few enough that a model stuck in a retry
 * loop stops inside the route's 60-second budget rather than at it.
 */
export const ASSISTANT_MAX_STEPS = 8;

/** The model, or the script. Throws when a live run has no key. */
function assistantModel() {
  if (isAiMock()) return mockAssistantModel();

  const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
  if (apiKey === "") {
    throw new Error(
      "ANTHROPIC_API_KEY is not set (set AI_MOCK=1 to run the assistant on the scripted model instead).",
    );
  }
  return createAnthropic({ apiKey })(ASSISTANT_MODEL);
}

/**
 * One agent per request. It is cheap to build and it must not be cached: the
 * system prompt carries the caller's own properties and roles, so a shared
 * agent would be a shared scope, which is the one thing this feature cannot
 * afford.
 */
export function createAssistantAgent(scope: AssistantScope) {
  return new ToolLoopAgent({
    model: assistantModel(),
    instructions: buildAssistantSystem(scope),
    tools: assistantTools,
    stopWhen: stepCountIs(ASSISTANT_MAX_STEPS),
  });
}

export type AssistantAgent = ReturnType<typeof createAssistantAgent>;

/** The UIMessage type the route streams and the chat page renders. */
export type AssistantUIMessage = InferAgentUIMessage<AssistantAgent>;
