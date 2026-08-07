/**
 * Mock plumbing stub (T017) — deterministic fixtures used whenever
 * `isAiMock()` (AI_MOCK=1) is true. No network, no keys.
 *
 * The extraction fixtures are readings of real documents (T048): every quote
 * below is a verbatim line-substring of supabase/seed/fixtures/sample-lease.pdf
 * or sample-warranty.pdf, on the page named. The generator that writes those
 * PDFs (supabase/seed/fixtures/generate-fixtures.mjs, `npm run fixtures`)
 * asserts exactly that, so a mocked run tells the same story a real extraction
 * of the sample would. tests/unit/ai-schemas.test.ts parses them against the
 * Zod schemas as its golden fixtures.
 *
 * STUB STATUS: the extraction types here hand-mirror contracts/ai-schemas.md
 * rather than being z.infer<> of lib/ai/schemas/* (the fixtures parse cleanly
 * against those today); the triage fixture below is typed from the schema, and
 * the assistant's scripted model (T071) lives at the bottom of this file.
 *
 * ⚠️ MOCK_LEASE_EXTRACTION and MOCK_WARRANTY_EXTRACTION are mirrored in
 *    supabase/functions/process-extraction-job/index.ts, which serves them
 *    when the worker runs with AI_MOCK=1. Deno cannot import from the Next app
 *    tree, so the worker carries a copy — change both together, or a mocked
 *    upload and a mocked assertion will quietly disagree.
 */
import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3Content,
  LanguageModelV3Prompt,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from "@ai-sdk/provider";

import type { TriageResult } from "@/lib/ai/schemas/triage";

// ---------------------------------------------------------------------------
// Shared wrapper (contracts/ai-schemas.md §Shared wrapper)
// ---------------------------------------------------------------------------

export type Confidence = "high" | "medium" | "low";

export interface Citation {
  /** 1-based page number in the source document. */
  page: number;
  /** Verbatim quote anchoring the extracted value. */
  quote: string;
}

export interface Cited<T> {
  value: T | null;
  confidence: Confidence;
  citation: Citation | null;
}

const cited = <T>(value: T, page: number, quote: string): Cited<T> => ({
  value,
  confidence: "high",
  citation: { page, quote },
});

// ---------------------------------------------------------------------------
// LeaseExtraction fixture (job_type 'lease_extraction')
// Reads supabase/seed/fixtures/sample-lease.pdf — keep the two in lockstep.
// ---------------------------------------------------------------------------

export interface MockLeaseExtraction {
  rent_amount_cents: Cited<number>;
  rent_due_day: Cited<number>;
  start_date: Cited<string>;
  end_date: Cited<string>;
  deposit_cents: Cited<number>;
  late_fee: Cited<{ kind: "flat" | "percent"; amount: number; grace_days: number }>;
  notice_period_days: Cited<number>;
  parties: { landlord: string | null; tenants: string[] };
  policies: {
    pets: Cited<string>;
    smoking: Cited<string>;
    utilities_included: Cited<string[]>;
  };
}

export const MOCK_LEASE_EXTRACTION: MockLeaseExtraction = {
  rent_amount_cents: cited(185000, 1, "Monthly rent of $1,850.00"),
  rent_due_day: cited(1, 1, "due on the first (1st) day of each month"),
  start_date: cited("2026-09-01", 1, "commencing September 1, 2026"),
  end_date: cited("2027-08-31", 1, "ending August 31, 2027"),
  deposit_cents: cited(185000, 2, "security deposit of $1,850.00"),
  late_fee: cited(
    { kind: "flat", amount: 7500, grace_days: 5 },
    2,
    "$75 late fee after a five (5) day grace period",
  ),
  notice_period_days: cited(60, 3, "sixty (60) days written notice"),
  parties: {
    landlord: "Birchwood Property Holdings LLC",
    tenants: ["Jordan Reyes"],
  },
  policies: {
    pets: cited("One cat permitted with $250 pet deposit", 3, "one (1) cat"),
    smoking: cited("Smoking prohibited", 3, "Smoking is strictly prohibited"),
    utilities_included: cited(["water", "trash"], 3, "water and trash included"),
  },
};

// ---------------------------------------------------------------------------
// WarrantyExtraction fixture (job_type 'warranty_extraction')
// Reads supabase/seed/fixtures/sample-warranty.pdf — keep the two in lockstep.
// ---------------------------------------------------------------------------

export interface MockWarrantyExtraction {
  provider: Cited<string>;
  policy_number: Cited<string>;
  coverage_start: Cited<string>;
  coverage_end: Cited<string>;
  coverage_items: Cited<string[]>;
  exclusions: Cited<string[]>;
  claim_phone: Cited<string>;
  claim_url: Cited<string>;
}

export const MOCK_WARRANTY_EXTRACTION: MockWarrantyExtraction = {
  provider: cited("HomeShield Appliance Care", 1, "HomeShield Appliance Care"),
  policy_number: cited("HS-2048-8812", 1, "Policy No. HS-2048-8812"),
  coverage_start: cited("2026-01-15", 1, "effective January 15, 2026"),
  coverage_end: cited("2029-01-14", 1, "through January 14, 2029"),
  coverage_items: cited(
    ["compressor", "sealed system", "electronic controls", "labor"],
    2,
    "compressor, sealed system, and electronic controls, including labor",
  ),
  exclusions: cited(
    ["cosmetic damage", "door seals", "misuse"],
    2,
    "excludes cosmetic damage, door seals, and damage from misuse",
  ),
  claim_phone: cited("1-800-555-0142", 3, "call 1-800-555-0142"),
  claim_url: cited("https://claims.homeshield.example", 3, "claims.homeshield.example"),
};

// ---------------------------------------------------------------------------
// TriageResult fixture (synchronous /api/ai/triage)
// Keyed off description keywords per the mock contract ("leak" -> plumbing/high).
// Typed from the schema, and parsed through it by lib/ai/triage.ts — a fixture
// the contract would reject must fail the mocked run too, or AI_MOCK=1 stops
// being evidence of anything.
// ---------------------------------------------------------------------------

export type MockTriageResult = TriageResult;

const TRIAGE_KEYWORDS: Array<{
  pattern: RegExp;
  result: Pick<MockTriageResult, "category" | "urgency" | "likely_cause" | "diy_feasible">;
}> = [
  {
    pattern: /gas|carbon monoxide|smoke|fire/i,
    result: {
      category: "safety",
      urgency: "emergency",
      likely_cause: "Possible gas or fire hazard",
      diy_feasible: false,
    },
  },
  {
    pattern: /leak|drip|water|pipe|faucet|toilet/i,
    result: {
      category: "plumbing",
      urgency: "high",
      likely_cause: "Failed fixture seal or supply-line leak",
      diy_feasible: false,
    },
  },
  {
    pattern: /outlet|breaker|spark|wiring|power/i,
    result: {
      category: "electrical",
      urgency: "high",
      likely_cause: "Tripped breaker or failing outlet",
      diy_feasible: false,
    },
  },
  {
    pattern: /heat|furnace|ac\b|air condition|thermostat/i,
    result: {
      category: "hvac",
      urgency: "medium",
      likely_cause: "HVAC component or thermostat fault",
      diy_feasible: false,
    },
  },
];

export function mockTriageResult(description: string): MockTriageResult {
  const match = TRIAGE_KEYWORDS.find(({ pattern }) => pattern.test(description));
  const base = match?.result ?? {
    category: "other" as const,
    urgency: "low" as const,
    likely_cause: "Not determinable from the description",
    diy_feasible: true,
  };
  return {
    ...base,
    suggested_next_steps: [
      "Document the issue with photos",
      "Shut off the affected fixture or circuit if safe to do so",
      "Schedule an inspection",
    ],
    questions_for_reporter: [
      "When did the issue start?",
      "Is it getting worse?",
    ],
  };
}

// ---------------------------------------------------------------------------
// Assistant mock model (T071) — the scripted half of the mock contract.
//
// `AI_MOCK=1` has to make the assistant DEMOABLE, not merely non-crashing: the
// point of the milestone is that the model reads real data through real tools
// and asks permission before it writes. So this is not a canned reply — it is
// a tiny language model that plays exactly the script the mock contract
// promises (contracts/ai-schemas.md §Mock contract):
//
//   1. an ordinary question   -> one READ tool call, then an answer written
//                                from that tool's actual result;
//   2. "remind me to ..."     -> one WRITE tool call, which the SDK holds for
//                                approval, then an answer that depends on
//                                whether the user approved or denied.
//
// Everything downstream of the model is the real thing: the real ToolLoopAgent,
// the real approval round-trip, the real RLS-scoped tools, the real persistence.
// Only the token generator is fake — which is what makes a keyless Playwright
// run (tests/e2e/assistant.spec.ts) evidence of anything at all.
// ---------------------------------------------------------------------------

/** Cost of a mocked turn. Zero, honestly reported. */
const NO_USAGE: LanguageModelV3Usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

/** The read tool the script reaches for when nothing more specific fits. */
const DEFAULT_READ_TOOL = "list_properties";

/** Phrases that mean "write something down", and what they map to. */
const WRITE_INTENT = /\b(remind me|add a task|create a task|to-?do|task to)\b/i;

interface ScriptedToolCall {
  kind: "tool-call";
  toolName: string;
  input: unknown;
}

interface ScriptedText {
  kind: "text";
  text: string;
}

type ScriptedTurn = ScriptedToolCall | ScriptedText;

/** The last thing the user actually typed, flattened to text. */
function lastUserText(prompt: LanguageModelV3Prompt): string {
  for (let index = prompt.length - 1; index >= 0; index -= 1) {
    const message = prompt[index];
    if (message.role !== "user") continue;
    return message.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join(" ")
      .trim();
  }
  return "";
}

/** The tool results the previous step produced, if the loop has run once. */
function lastToolResults(prompt: LanguageModelV3Prompt) {
  for (let index = prompt.length - 1; index >= 0; index -= 1) {
    const message = prompt[index];
    if (message.role !== "tool") continue;
    return message.content.filter((part) => part.type === "tool-result");
  }
  return [];
}

/** A title for the task the user asked to be reminded of. */
function taskTitleFrom(text: string): string {
  const stripped = text
    .replace(/^\s*(please\s+)?(can you\s+)?/i, "")
    .replace(WRITE_INTENT, "")
    .replace(/^\s*(to|about)\s+/i, "")
    .replace(/[.?!]+\s*$/, "")
    .trim();
  return stripped === "" ? "Follow up" : stripped.slice(0, 200);
}

/** A sentence about what a read tool actually returned — grounded, not canned. */
function answerFromToolResult(toolName: string, output: unknown): string {
  const value =
    output && typeof output === "object" && "type" in output
      ? (output as { type: string; value?: unknown; reason?: string })
      : null;

  // A denial reaches the model either as `execution-denied` or, when the SDK
  // replays a stored `output-denied` part, as an `error-text` saying so
  // (convertToModelMessages). Both mean the same thing: nothing was written.
  const denied =
    value?.type === "execution-denied" ||
    (value?.type === "error-text" &&
      typeof value.value === "string" &&
      /denied/i.test(value.value));
  if (denied) {
    return "Understood — I have not written anything. Tell me if you want to change any of it and I will propose it again.";
  }

  const payload = value?.type === "json" ? value.value : undefined;
  const record =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};

  if (typeof record.error === "string") {
    return `I could not read that: ${record.error}`;
  }

  if (toolName === "list_properties") {
    const properties = Array.isArray(record.properties)
      ? (record.properties as Array<{ name?: string; mode?: string; your_role?: string }>)
      : [];
    if (properties.length === 0) {
      return "You have not added a property yet, so there is nothing for me to look at. Add one and I can start answering questions about it.";
    }
    const listed = properties
      .map(
        (property) =>
          `${property.name} (${property.mode}, you are ${property.your_role})`,
      )
      .join("; ");
    return `You have ${properties.length} ${properties.length === 1 ? "property" : "properties"}: ${listed}. Ask me about any of them — maintenance, money, leases, or what is coming up.`;
  }

  if (typeof record.message === "string") {
    return record.message;
  }

  // Anything else: report what came back rather than inventing a summary of it.
  return `Here is what your records say: ${JSON.stringify(payload ?? null)}`;
}

/**
 * What the scripted model does next, given the conversation so far. Pure, so
 * `doGenerate` and `doStream` cannot tell different stories.
 */
export function scriptAssistantTurn(
  options: LanguageModelV3CallOptions,
): ScriptedTurn {
  const results = lastToolResults(options.prompt);
  if (results.length > 0) {
    const last = results[results.length - 1];
    return {
      kind: "text",
      text: answerFromToolResult(last.toolName, last.output),
    };
  }

  const text = lastUserText(options.prompt);
  const available = new Set(
    (options.tools ?? []).map((tool) => ("name" in tool ? tool.name : "")),
  );

  if (WRITE_INTENT.test(text) && available.has("create_task")) {
    return {
      kind: "tool-call",
      toolName: "create_task",
      input: {
        title: taskTitleFrom(text),
        notes: null,
        property_id: null,
        assigned_to: null,
        due_on: null,
        recurrence: "none",
      },
    };
  }

  if (available.has(DEFAULT_READ_TOOL)) {
    return { kind: "tool-call", toolName: DEFAULT_READ_TOOL, input: {} };
  }

  return {
    kind: "text",
    text: "I do not have a way to look that up right now.",
  };
}

/** Deterministic ids: a mocked run reads the same twice. */
function mockId(prefix: string, options: LanguageModelV3CallOptions): string {
  return `${prefix}-${options.prompt.length}`;
}

function turnToContent(
  turn: ScriptedTurn,
  options: LanguageModelV3CallOptions,
): LanguageModelV3Content[] {
  return turn.kind === "text"
    ? [{ type: "text", text: turn.text }]
    : [
        {
          type: "tool-call",
          toolCallId: mockId("mock-call", options),
          toolName: turn.toolName,
          input: JSON.stringify(turn.input),
        },
      ];
}

function turnToStream(
  turn: ScriptedTurn,
  options: LanguageModelV3CallOptions,
): LanguageModelV3StreamPart[] {
  if (turn.kind === "text") {
    const id = mockId("mock-text", options);
    // Chunked on word boundaries so the UI's streaming path is exercised
    // rather than bypassed by a single delta.
    const chunks = turn.text.match(/\S+\s*/g) ?? [turn.text];
    return [
      { type: "text-start", id },
      ...chunks.map(
        (delta): LanguageModelV3StreamPart => ({
          type: "text-delta",
          id,
          delta,
        }),
      ),
      { type: "text-end", id },
    ];
  }

  const id = mockId("mock-call", options);
  const input = JSON.stringify(turn.input);
  return [
    { type: "tool-input-start", id, toolName: turn.toolName },
    { type: "tool-input-delta", id, delta: input },
    { type: "tool-input-end", id },
    {
      type: "tool-call",
      toolCallId: id,
      toolName: turn.toolName,
      input,
    },
  ];
}

/**
 * A `LanguageModelV3` that plays the script above. Handed to the real
 * `ToolLoopAgent` by lib/ai/assistant.ts whenever `AI_MOCK=1`.
 */
export function mockAssistantModel(): LanguageModelV3 {
  return {
    specificationVersion: "v3",
    provider: "homeos-mock",
    modelId: "mock",
    supportedUrls: {},

    async doGenerate(options) {
      const turn = scriptAssistantTurn(options);
      return {
        content: turnToContent(turn, options),
        finishReason: {
          unified: turn.kind === "text" ? "stop" : "tool-calls",
          raw: undefined,
        },
        usage: NO_USAGE,
        warnings: [],
      };
    },

    async doStream(options) {
      const turn = scriptAssistantTurn(options);
      const parts: LanguageModelV3StreamPart[] = [
        { type: "stream-start", warnings: [] },
        ...turnToStream(turn, options),
        {
          type: "finish",
          finishReason: {
            unified: turn.kind === "text" ? "stop" : "tool-calls",
            raw: undefined,
          },
          usage: NO_USAGE,
        },
      ];

      return {
        stream: new ReadableStream<LanguageModelV3StreamPart>({
          start(controller) {
            for (const part of parts) controller.enqueue(part);
            controller.close();
          },
        }),
      };
    },
  };
}
