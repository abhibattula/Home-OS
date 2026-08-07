/**
 * Maintenance triage (T052) — the model half of POST /api/ai/triage.
 *
 * Same two-path shape as lib/ai/qa.ts: `AI_MOCK=1` answers from the keyword
 * fixtures in lib/ai/mock.ts, and everything else calls TRIAGE_MODEL. Both
 * paths return through the same Zod parse, so a mocked run and a live run make
 * the same promise about the shape of what lands in `ai_triage`.
 *
 * This module throws on every failure — no key, a refusal, an empty reply,
 * unparseable JSON, a shape the schema rejects. The caller turns that into a
 * 502 and leaves the maintenance request exactly as it was filed: still
 * visible, still in the thread, still ready to be triaged again
 * (Constitution P3 — AI degrades, the product does not).
 */
import Anthropic from "@anthropic-ai/sdk";

import { mockTriageResult } from "@/lib/ai/mock";
import { isAiMock, TRIAGE_MODEL } from "@/lib/ai/models";
import { buildTriageUser, TRIAGE_SYSTEM } from "@/lib/ai/prompts/triage";
import { TriageResult } from "@/lib/ai/schemas/triage";
import { toJsonSchema } from "@/lib/ai/schemas/to-json-schema";

/**
 * Generous for a reply that is six short fields — structured output pays for
 * the schema in tokens, and a truncated JSON object is a failed triage.
 */
const MAX_TOKENS = 2000;

/** How many photos the model is shown. Beyond this it stops adding signal. */
export const TRIAGE_PHOTO_LIMIT = 3;

export interface TriageInput {
  title: string;
  description: string;
  /** "Unit 2B" / "Kitchen", when the reporter said where. */
  location?: string | null;
  /** Short-lived signed URLs for the attached photos, newest first. */
  photoUrls?: string[];
}

export interface TriageOutcome {
  triage: TriageResult;
  /** Model id, or "mock" when the fixtures answered. */
  model: string;
}

// ---------------------------------------------------------------------------
// Mock path
// ---------------------------------------------------------------------------

/**
 * The deterministic fixture, parsed through the real schema. Routing it
 * through `TriageResult` rather than trusting the literal is the point: if the
 * fixtures and the contract ever drift, the mocked path fails the same way the
 * live one would instead of quietly serving a shape nothing else accepts.
 */
export function mockTriage(input: TriageInput): TriageOutcome {
  const fixture = mockTriageResult(`${input.title} ${input.description}`);
  return { triage: TriageResult.parse(fixture), model: "mock" };
}

// ---------------------------------------------------------------------------
// Live path
// ---------------------------------------------------------------------------

interface ModelTextBlock {
  type: string;
  text?: string;
}

/** Structured output arrives as one text block of JSON; be tolerant of fences. */
function parseJsonReply(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  return JSON.parse(trimmed);
}

/**
 * Built once at module load so a schema edit that structured output would
 * reject fails here — loudly, at import — rather than as an opaque 400 on the
 * first tenant who reports a leak.
 */
const TRIAGE_JSON_SCHEMA = toJsonSchema(TriageResult);

async function askModel(input: TriageInput): Promise<TriageOutcome> {
  const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
  if (apiKey === "") {
    throw new Error(
      "ANTHROPIC_API_KEY is not set (set AI_MOCK=1 to triage from the local fixtures instead).",
    );
  }

  const photoUrls = (input.photoUrls ?? []).slice(0, TRIAGE_PHOTO_LIMIT);

  // Images first, then the text that refers to them — the same ordering the
  // extraction worker uses for documents, and the one the API expects.
  const content: Anthropic.ContentBlockParam[] = [
    ...photoUrls.map(
      (url): Anthropic.ImageBlockParam => ({
        type: "image",
        source: { type: "url", url },
      }),
    ),
    {
      type: "text",
      text: buildTriageUser({
        title: input.title,
        description: input.description,
        location: input.location ?? null,
        photoCount: photoUrls.length,
      }),
    },
  ];

  const client = new Anthropic({ apiKey });
  const response = await client.messages.create({
    model: TRIAGE_MODEL,
    max_tokens: MAX_TOKENS,
    system: TRIAGE_SYSTEM,
    messages: [{ role: "user", content }],
    // The schema is generated from the Zod above, with the keywords structured
    // output rejects stripped (lib/ai/schemas/to-json-schema.ts). The caps on
    // the two arrays survive only in the prompt and in the parse below.
    output_config: { format: { type: "json_schema", schema: TRIAGE_JSON_SCHEMA } },
  });

  // A safety classifier can decline; that arrives as a normal 200 with an
  // empty content array, so it must be checked before reading blocks.
  if (response.stop_reason === "refusal") {
    throw new Error("The model declined to triage that request.");
  }

  const text = (response.content as ModelTextBlock[])
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("")
    .trim();

  if (text === "") {
    throw new Error("The model returned an empty triage.");
  }

  return {
    triage: TriageResult.parse(parseJsonReply(text)),
    model: response.model ?? TRIAGE_MODEL,
  };
}

/** Triage one maintenance request. Throws; the route answers 502. */
export async function triageMaintenanceRequest(
  input: TriageInput,
): Promise<TriageOutcome> {
  return isAiMock() ? mockTriage(input) : await askModel(input);
}
