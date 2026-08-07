/**
 * process-extraction-job — the async extraction worker (T044).
 *
 * Input:  POST { "jobId": "<uuid>" }
 * Auth:   Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>. Invoked
 *         server-to-server only: fire-and-forget from lib/db/extraction.ts and
 *         re-invoked by the daily cron sweep. Never called from a browser.
 *
 * Required secrets (`supabase secrets set …`, or supabase/.env locally):
 *   ANTHROPIC_API_KEY          — omit only when AI_MOCK=1
 *   SUPABASE_URL               — injected automatically on the platform
 *   SUPABASE_SERVICE_ROLE_KEY  — injected automatically on the platform
 *   AI_MOCK                    — "1" writes fixtures and never calls the API
 *
 * Flow: load job + document -> mark processing -> download the PDF from the
 * private property-files bucket -> pass 1 (structured output, no citations)
 * -> pass 2 (citations, no structured output) -> merge -> write result,
 * documents.extracted_text, and documents.ai_summary for summary jobs.
 *
 * The two passes exist because `citations` and `output_config.format` in the
 * same request are an HTTP 400: you can have a schema or you can have page
 * anchors, not both. So pass 1 fixes the shape and pass 2 earns the citations.
 *
 * This function NEVER writes leases or warranties. Acceptance is a human
 * action in the review UI (contracts/api-routes.md).
 *
 * ============================================================================
 * ⚠️ MIRRORED CODE. Deno cannot import from the Next app tree, so the JSON
 *    schemas, the prompts and the AI_MOCK fixtures below are hand-copied from:
 *      lib/ai/schemas/{lease,warranty}-extraction.ts  (LEASE/WARRANTY_SCHEMA)
 *      lib/ai/prompts/extraction.ts                   (the prompt constants)
 *      lib/ai/mock.ts                                 (MOCK_* fixtures)
 *    Those files are the source of truth — change them and this together.
 * ============================================================================
 */
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js";

// ---------------------------------------------------------------------------
// Constants (mirror of lib/ai/models.ts + lib/db/documents.ts)
// ---------------------------------------------------------------------------

/** EXTRACTION_MODEL — lib/ai/models.ts. No date suffix. */
const EXTRACTION_MODEL = "claude-opus-5";

/** Private bucket every property file lives in (0003_claims_storage.sql). */
const BUCKET = "property-files";

/**
 * Extended thinking is on by default on claude-opus-5 and max_tokens caps
 * thinking PLUS visible output — a tight budget truncates the answer
 * mid-object, which reads as "the model returned invalid JSON".
 */
const MAX_TOKENS = 16000;

// ---------------------------------------------------------------------------
// JSON Schemas — mirror of lib/ai/schemas/*.ts as emitted by
// lib/ai/schemas/to-json-schema.ts: draft 2020-12, additionalProperties false
// everywhere, every property in `required`, and none of the numeric/string
// bounds structured output rejects.
// ---------------------------------------------------------------------------

type JsonSchema = Record<string, unknown>;

const CONFIDENCE_SCHEMA: JsonSchema = {
  type: "string",
  enum: ["high", "medium", "low"],
};

const CITATION_SCHEMA: JsonSchema = {
  anyOf: [
    {
      type: "object",
      properties: { page: { type: "integer" }, quote: { type: "string" } },
      required: ["page", "quote"],
      additionalProperties: false,
    },
    { type: "null" },
  ],
};

/** The `Cited<T>` wrapper — contracts/ai-schemas.md §Shared wrapper. */
function cited(value: JsonSchema): JsonSchema {
  return {
    type: "object",
    properties: {
      value: { anyOf: [value, { type: "null" }] },
      confidence: CONFIDENCE_SCHEMA,
      citation: CITATION_SCHEMA,
    },
    required: ["value", "confidence", "citation"],
    additionalProperties: false,
  };
}

const STRING_LIST: JsonSchema = { type: "array", items: { type: "string" } };

const LEASE_SCHEMA: JsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {
    rent_amount_cents: cited({ type: "integer" }),
    rent_due_day: cited({ type: "integer" }),
    start_date: cited({ type: "string", format: "date" }),
    end_date: cited({ type: "string", format: "date" }),
    deposit_cents: cited({ type: "integer" }),
    late_fee: cited({
      type: "object",
      properties: {
        kind: { type: "string", enum: ["flat", "percent"] },
        amount: { type: "number" },
        grace_days: { type: "integer" },
      },
      required: ["kind", "amount", "grace_days"],
      additionalProperties: false,
    }),
    notice_period_days: cited({ type: "integer" }),
    parties: {
      type: "object",
      properties: {
        landlord: { anyOf: [{ type: "string" }, { type: "null" }] },
        tenants: STRING_LIST,
      },
      required: ["landlord", "tenants"],
      additionalProperties: false,
    },
    policies: {
      type: "object",
      properties: {
        pets: cited({ type: "string" }),
        smoking: cited({ type: "string" }),
        utilities_included: cited(STRING_LIST),
      },
      required: ["pets", "smoking", "utilities_included"],
      additionalProperties: false,
    },
  },
  required: [
    "rent_amount_cents",
    "rent_due_day",
    "start_date",
    "end_date",
    "deposit_cents",
    "late_fee",
    "notice_period_days",
    "parties",
    "policies",
  ],
  additionalProperties: false,
};

const LEASE_CITED_PATHS = [
  "rent_amount_cents",
  "rent_due_day",
  "start_date",
  "end_date",
  "deposit_cents",
  "late_fee",
  "notice_period_days",
  "policies.pets",
  "policies.smoking",
  "policies.utilities_included",
];

const WARRANTY_SCHEMA: JsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {
    provider: cited({ type: "string" }),
    policy_number: cited({ type: "string" }),
    coverage_start: cited({ type: "string", format: "date" }),
    coverage_end: cited({ type: "string", format: "date" }),
    coverage_items: cited(STRING_LIST),
    exclusions: cited(STRING_LIST),
    claim_phone: cited({ type: "string" }),
    claim_url: cited({ type: "string" }),
  },
  required: [
    "provider",
    "policy_number",
    "coverage_start",
    "coverage_end",
    "coverage_items",
    "exclusions",
    "claim_phone",
    "claim_url",
  ],
  additionalProperties: false,
};

const WARRANTY_CITED_PATHS = [
  "provider",
  "policy_number",
  "coverage_start",
  "coverage_end",
  "coverage_items",
  "exclusions",
  "claim_phone",
  "claim_url",
];

// ---------------------------------------------------------------------------
// Prompts — mirror of lib/ai/prompts/extraction.ts
// ---------------------------------------------------------------------------

const EXTRACTION_PASS1_SYSTEM =
  `You extract facts from property documents for a home and rental management app. A person reviews everything you return before it is saved, so a blank is cheap and a plausible invention is expensive.

Rules:
- Use only the attached document. Never infer a value from what such documents usually say.
- A field the document does not state gets value null, confidence "low", and citation null. Do not guess.
- Money is an integer number of cents: $1,850.00 is 185000. Dates are ISO calendar dates: 2026-09-01.
- Every citation quote is copied verbatim from the document, is one sentence or shorter, and contains the value it supports.
- citation.page is the 1-based page the quote appears on.
- confidence: "high" when the document states the fact plainly; "medium" when you had to read it indirectly or combine two statements; "low" when you are unsure or the field is absent.`;

const LEASE_PASS1_USER =
  `Extract the lease terms from the attached lease agreement.

Notes for this document type:
- rent_amount_cents is the recurring rent, not the first payment or the total for the term.
- deposit_cents is the security deposit only. Ignore pet, key and cleaning deposits.
- late_fee.kind is "flat" for a fixed charge (amount is cents) or "percent" for a percentage of rent (amount is the percentage). grace_days is the days after the due date before the fee applies; 0 if none is stated.
- notice_period_days is the notice a party must give to end or not renew the lease.
- policies.pets and policies.smoking are one short sentence each, in the document's own terms.
- policies.utilities_included lists only the utilities the landlord pays.`;

const WARRANTY_PASS1_USER =
  `Extract the warranty terms from the attached warranty or service contract.

Notes for this document type:
- provider is the company that honours the claim, not the retailer or the manufacturer of the appliance unless they are the same.
- coverage_items lists what is covered, one short noun phrase each.
- exclusions lists what is explicitly not covered, one short noun phrase each.
- claim_phone and claim_url are the contact details for making a claim, copied exactly as printed.`;

const EXTRACTION_PASS2_SYSTEM =
  `You audit a first-pass extraction against the document it came from. For each field you are given the value a previous pass produced. Re-read the document and decide, field by field, whether it actually says that.

For each field:
- Keep the value when the document supports it.
- Replace it when the document says something different.
- Set it to null when the document does not state the field at all. A first pass that invented a value must be corrected to null, not softened.
- Set confidence to "high" only when your quote states the value plainly, "medium" when the support is indirect, and "low" when you could not find real support. Never keep a "high" you cannot quote.
- quote is copied verbatim from the document and contains the value. Use an empty string only when the field is absent.

Same conventions as before: money in integer cents, dates as YYYY-MM-DD.

Output rules:
- Return ONLY a JSON array. No prose before or after it, no markdown fences.
- One element per field: {"path": "<the exact path given>", "value": <same shape as the first-pass value, or null>, "confidence": "high" | "medium" | "low", "quote": "<verbatim text>"}
- Include every path listed, in the order given, and use those paths exactly.`;

function buildPass2User(
  kind: "lease" | "warranty",
  pass1Result: unknown,
  paths: string[],
): string {
  const noun = kind === "lease" ? "lease agreement" : "warranty";
  return `Audit this first-pass extraction against the attached ${noun}.

Fields to audit, by path:
${paths.map((path) => `- ${path}`).join("\n")}

First-pass result:
${JSON.stringify(pass1Result, null, 2)}

Return the JSON array described in your instructions.`;
}

const DOC_SUMMARY_MARKER = "SUMMARY:";
const DOC_FACTS_MARKER = "KEY FACTS:";

const DOC_SUMMARY_SYSTEM =
  `You summarise documents that people keep about their home or rental — manuals, insurance policies, receipts, notices, inspection reports.

Rules:
- Use only the attached document. Say nothing it does not say.
- Write for the owner, in plain language, no preamble.
- Quote the document verbatim for every fact, so the quotes stay searchable later.`;

const DOC_SUMMARY_USER = `Summarise the attached document in exactly this format:

${DOC_SUMMARY_MARKER}
Two to four sentences: what this document is, who issued it, and what it obliges or entitles the owner to.

${DOC_FACTS_MARKER}
- One line per fact that matters later (dates, amounts, model or policy numbers, contacts, deadlines), each quoting the document verbatim.

If the document is too short or unreadable to summarise, say so under ${DOC_SUMMARY_MARKER} and leave ${DOC_FACTS_MARKER} empty.`;

function parseDocSummary(text: string): { summary: string; facts: string } {
  const trimmed = text.trim();
  const summaryIndex = trimmed.indexOf(DOC_SUMMARY_MARKER);
  const factsIndex = trimmed.indexOf(DOC_FACTS_MARKER);

  if (summaryIndex === -1 && factsIndex === -1) {
    return { summary: trimmed, facts: "" };
  }

  const summaryStart = summaryIndex === -1
    ? 0
    : summaryIndex + DOC_SUMMARY_MARKER.length;
  const summaryEnd = factsIndex === -1 ? trimmed.length : factsIndex;

  return {
    summary: trimmed.slice(summaryStart, summaryEnd).trim(),
    facts: factsIndex === -1
      ? ""
      : trimmed.slice(factsIndex + DOC_FACTS_MARKER.length).trim(),
  };
}

// ---------------------------------------------------------------------------
// AI_MOCK fixtures — mirror of lib/ai/mock.ts. Local dev and Playwright run
// entirely on these: no key, no network, deterministic output (Constitution
// P3). Every quote is a verbatim line of supabase/seed/fixtures/sample-*.pdf
// on the page named (T048), so a mocked run reads like a real one.
// ---------------------------------------------------------------------------

function mockCited(value: unknown, page: number, quote: string) {
  return { value, confidence: "high", citation: { page, quote } };
}

const MOCK_LEASE_EXTRACTION = {
  rent_amount_cents: mockCited(185000, 1, "Monthly rent of $1,850.00"),
  rent_due_day: mockCited(1, 1, "due on the first (1st) day of each month"),
  start_date: mockCited("2026-09-01", 1, "commencing September 1, 2026"),
  end_date: mockCited("2027-08-31", 1, "ending August 31, 2027"),
  deposit_cents: mockCited(185000, 2, "security deposit of $1,850.00"),
  late_fee: mockCited(
    { kind: "flat", amount: 7500, grace_days: 5 },
    2,
    "$75 late fee after a five (5) day grace period",
  ),
  notice_period_days: mockCited(60, 3, "sixty (60) days written notice"),
  parties: {
    landlord: "Birchwood Property Holdings LLC",
    tenants: ["Jordan Reyes"],
  },
  policies: {
    pets: mockCited("One cat permitted with $250 pet deposit", 3, "one (1) cat"),
    smoking: mockCited(
      "Smoking prohibited",
      3,
      "Smoking is strictly prohibited",
    ),
    utilities_included: mockCited(
      ["water", "trash"],
      3,
      "water and trash included",
    ),
  },
};

const MOCK_WARRANTY_EXTRACTION = {
  provider: mockCited(
    "HomeShield Appliance Care",
    1,
    "HomeShield Appliance Care",
  ),
  policy_number: mockCited("HS-2048-8812", 1, "Policy No. HS-2048-8812"),
  coverage_start: mockCited("2026-01-15", 1, "effective January 15, 2026"),
  coverage_end: mockCited("2029-01-14", 1, "through January 14, 2029"),
  coverage_items: mockCited(
    ["compressor", "sealed system", "electronic controls", "labor"],
    2,
    "compressor, sealed system, and electronic controls, including labor",
  ),
  exclusions: mockCited(
    ["cosmetic damage", "door seals", "misuse"],
    2,
    "excludes cosmetic damage, door seals, and damage from misuse",
  ),
  claim_phone: mockCited("1-800-555-0142", 3, "call 1-800-555-0142"),
  claim_url: mockCited(
    "https://claims.homeshield.example",
    3,
    "claims.homeshield.example",
  ),
};

const MOCK_DOC_SUMMARY = {
  summary:
    "A manufacturer document kept with the property. It records the model and serial number, the purchase date, and the terms under which the owner can claim service.",
  facts: [
    "- Model number: printed on the rating plate inside the door",
    "- Registration must be completed within 90 days of purchase",
    "- Service line: 1-800-555-0142",
  ].join("\n"),
};

// ---------------------------------------------------------------------------
// Model plumbing
// ---------------------------------------------------------------------------

interface ModelCitation {
  cited_text?: string;
  start_page_number?: number;
  end_page_number?: number;
}

interface ModelContentBlock {
  type: string;
  text?: string;
  citations?: ModelCitation[] | null;
}

interface ModelResponse {
  model?: string;
  stop_reason?: string | null;
  stop_details?: { category?: string | null; explanation?: string | null } | null;
  content?: ModelContentBlock[];
}

/**
 * The SDK's parameter types trail the API for `output_config` and for
 * citations on a document block, and nothing type-checks this file against the
 * Next project, so requests are built as plain objects and cast once here.
 */
function createMessage(
  client: Anthropic,
  body: Record<string, unknown>,
): Promise<ModelResponse> {
  return client.messages.create(body as never) as unknown as Promise<
    ModelResponse
  >;
}

/** A PDF content block. Placed BEFORE the text block, always. */
function documentBlock(base64: string, withCitations: boolean) {
  return {
    type: "document",
    source: {
      type: "base64",
      media_type: "application/pdf",
      data: base64,
    },
    ...(withCitations ? { citations: { enabled: true } } : {}),
  };
}

/** Every text block, concatenated. Empty when the model returned no text. */
function textOf(response: ModelResponse): string {
  return (response.content ?? [])
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("")
    .trim();
}

/** Every citation across every block, in reply order. */
function citationsOf(response: ModelResponse): ModelCitation[] {
  const out: ModelCitation[] = [];
  for (const block of response.content ?? []) {
    for (const citation of block.citations ?? []) out.push(citation);
  }
  return out;
}

/**
 * Safety classifiers can decline a request; that arrives as a normal 200 with
 * `stop_reason: "refusal"` and possibly empty content, so it must be checked
 * before reading `content` (claude-api skill, refusal handling).
 */
function assertNotRefused(response: ModelResponse, pass: string): void {
  if (response.stop_reason === "refusal") {
    const category = response.stop_details?.category ?? "unspecified";
    throw new Error(
      `The model declined to process this document (${pass}, category: ${category}).`,
    );
  }
}

/** JSON out of a reply that may be fenced or wrapped in a stray sentence. */
function parseJsonReply(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(body);
  } catch {
    const first = body.search(/[[{]/);
    const last = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
    if (first === -1 || last <= first) {
      throw new Error("The model did not return JSON.");
    }
    return JSON.parse(body.slice(first, last + 1));
  }
}

// ---------------------------------------------------------------------------
// Merging pass 2 into pass 1
// ---------------------------------------------------------------------------

interface CitedField {
  value: unknown;
  confidence: string;
  citation: { page: number; quote: string } | null;
}

function fieldAt(result: unknown, path: string): CitedField | null {
  let node: unknown = result;
  for (const key of path.split(".")) {
    if (node === null || typeof node !== "object") return null;
    node = (node as Record<string, unknown>)[key];
  }
  if (node === null || typeof node !== "object") return null;
  const candidate = node as Record<string, unknown>;
  return "value" in candidate && "confidence" in candidate
    ? (candidate as unknown as CitedField)
    : null;
}

function normalise(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * The page a quote came from, taken from the citations the model attached to
 * its own reply. Pages are the whole point of pass 2 — a quote we cannot
 * anchor to a page keeps whatever page pass 1 claimed.
 */
function pageForQuote(quote: string, citations: ModelCitation[]): number | null {
  const needle = normalise(quote);
  if (needle === "") return null;
  for (const citation of citations) {
    const haystack = normalise(citation.cited_text ?? "");
    if (haystack === "") continue;
    if (haystack.includes(needle) || needle.includes(haystack)) {
      return citation.start_page_number ?? citation.end_page_number ?? null;
    }
  }
  return null;
}

const CONFIDENCES = new Set(["high", "medium", "low"]);

/**
 * Pass-2 verdicts win where present: a corrected value, a downgraded
 * confidence, a page-anchored quote. A path pass 2 did not mention keeps its
 * pass-1 answer untouched.
 */
function mergeVerdicts(
  result: Record<string, unknown>,
  verdicts: unknown,
  allowedPaths: string[],
  citations: ModelCitation[],
): number {
  if (!Array.isArray(verdicts)) return 0;

  let applied = 0;
  for (const raw of verdicts) {
    if (raw === null || typeof raw !== "object") continue;
    const verdict = raw as Record<string, unknown>;
    const path = typeof verdict.path === "string" ? verdict.path : "";
    if (!allowedPaths.includes(path)) continue;

    const field = fieldAt(result, path);
    if (!field) continue;

    if ("value" in verdict) field.value = verdict.value;

    if (
      typeof verdict.confidence === "string" &&
      CONFIDENCES.has(verdict.confidence)
    ) {
      field.confidence = verdict.confidence;
    }

    const quote = typeof verdict.quote === "string" ? verdict.quote.trim() : "";
    if (quote !== "") {
      const page = pageForQuote(quote, citations) ?? field.citation?.page ?? 1;
      field.citation = { page, quote };
    } else if (field.value === null) {
      field.citation = null;
    }

    applied += 1;
  }
  return applied;
}

/**
 * What lands in `documents.extracted_text`: the verbatim passages the model
 * quoted back, deduped and in reply order. They are real document text, which
 * is what the ILIKE document search and the grounded Q&A need — the JSON
 * scaffolding around them is not.
 */
function extractedTextFrom(
  citations: ModelCitation[],
  fallback: string,
): string {
  const seen = new Set<string>();
  const passages: string[] = [];
  for (const citation of citations) {
    const text = (citation.cited_text ?? "").trim();
    if (text === "") continue;
    const key = normalise(text);
    if (seen.has(key)) continue;
    seen.add(key);
    passages.push(text);
  }
  return passages.length > 0 ? passages.join("\n\n") : fallback.trim();
}

// ---------------------------------------------------------------------------
// Base64
// ---------------------------------------------------------------------------

/** Base64 with no newlines, which is what the document block requires. */
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + CHUNK),
    );
  }
  return btoa(binary);
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

interface ExtractionOutcome {
  result: Record<string, unknown>;
  extractedText: string;
  summary: string | null;
  model: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

Deno.serve(async (request: Request): Promise<Response> => {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const aiMock = Deno.env.get("AI_MOCK") === "1";

  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }
  if (serviceRoleKey === "" || supabaseUrl === "") {
    return json({ error: "Function is missing its Supabase environment" }, 500);
  }
  if (request.headers.get("Authorization") !== `Bearer ${serviceRoleKey}`) {
    return json({ error: "Unauthorized" }, 401);
  }

  let jobId = "";
  try {
    const body = await request.json();
    jobId = typeof body?.jobId === "string" ? body.jobId : "";
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  if (jobId === "") return json({ error: "jobId is required" }, 400);

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: job, error: jobError } = await supabase
    .from("extraction_jobs")
    .select("id, document_id, job_type, status, attempt_count")
    .eq("id", jobId)
    .maybeSingle();

  if (jobError) return json({ error: jobError.message }, 500);
  if (!job) return json({ error: "No such job" }, 404);

  // Idempotent under the cron sweep: a finished job is never redone.
  if (job.status === "succeeded") {
    return json({ ok: true, jobId, status: "succeeded", skipped: true });
  }

  await supabase
    .from("extraction_jobs")
    .update({
      status: "processing",
      started_at: new Date().toISOString(),
      error: null,
    })
    .eq("id", jobId);

  try {
    const { data: document, error: documentError } = await supabase
      .from("documents")
      .select("id, storage_path, mime_type, title")
      .eq("id", job.document_id)
      .maybeSingle();

    if (documentError) throw new Error(documentError.message);
    if (!document) throw new Error("The document has gone.");

    const outcome = aiMock
      ? mockOutcome(job.job_type)
      : await runExtraction(job.job_type, document, supabase);

    const finishedAt = new Date().toISOString();

    const { error: writeError } = await supabase
      .from("extraction_jobs")
      .update({
        status: "succeeded",
        model: outcome.model,
        result: outcome.result,
        error: null,
        finished_at: finishedAt,
      })
      .eq("id", jobId);
    if (writeError) throw new Error(writeError.message);

    const documentPatch: Record<string, string> = {};
    if (outcome.extractedText !== "") {
      documentPatch.extracted_text = outcome.extractedText;
    }
    if (job.job_type === "doc_summary" && outcome.summary) {
      documentPatch.ai_summary = outcome.summary;
    }
    if (Object.keys(documentPatch).length > 0) {
      await supabase
        .from("documents")
        .update(documentPatch)
        .eq("id", job.document_id);
    }

    return json({ ok: true, jobId, status: "succeeded" });
  } catch (thrown) {
    const message = thrown instanceof Error
      ? thrown.message
      : "Extraction failed for an unknown reason.";

    // Record state before returning, always: a job that silently stays
    // `processing` is invisible to the user and only the sweep can rescue it.
    await supabase
      .from("extraction_jobs")
      .update({
        status: "failed",
        error: message.slice(0, 2000),
        attempt_count: (job.attempt_count ?? 0) + 1,
        finished_at: new Date().toISOString(),
      })
      .eq("id", jobId);

    return json({ ok: false, jobId, status: "failed", error: message });
  }
});

// ---------------------------------------------------------------------------
// The two extraction paths
// ---------------------------------------------------------------------------

function mockOutcome(jobType: string): ExtractionOutcome {
  if (jobType === "lease_extraction") {
    return {
      result: MOCK_LEASE_EXTRACTION as unknown as Record<string, unknown>,
      extractedText: mockExtractedText(MOCK_LEASE_EXTRACTION),
      summary: null,
      model: "mock",
    };
  }
  if (jobType === "warranty_extraction") {
    return {
      result: MOCK_WARRANTY_EXTRACTION as unknown as Record<string, unknown>,
      extractedText: mockExtractedText(MOCK_WARRANTY_EXTRACTION),
      summary: null,
      model: "mock",
    };
  }
  return {
    result: { ...MOCK_DOC_SUMMARY },
    extractedText: MOCK_DOC_SUMMARY.facts,
    summary: MOCK_DOC_SUMMARY.summary,
    model: "mock",
  };
}

/** The fixture's quotes, so mocked runs still populate the search text. */
function mockExtractedText(fixture: Record<string, unknown>): string {
  const quotes: string[] = [];
  const walk = (node: unknown) => {
    if (node === null || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    const citation = record.citation as { quote?: string } | null | undefined;
    if (citation && typeof citation.quote === "string") {
      quotes.push(citation.quote);
      return;
    }
    for (const value of Object.values(record)) walk(value);
  };
  walk(fixture);
  return quotes.join("\n\n");
}

async function runExtraction(
  jobType: string,
  document: { storage_path: string; mime_type: string | null; title: string },
  // deno-lint-ignore no-explicit-any
  supabase: any,
): Promise<ExtractionOutcome> {
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
  if (apiKey === "") {
    throw new Error(
      "ANTHROPIC_API_KEY is not set on the function (set AI_MOCK=1 to run on fixtures).",
    );
  }

  if (document.mime_type && document.mime_type !== "application/pdf") {
    throw new Error("Only PDFs can be read by the extractor.");
  }

  const { data: file, error: downloadError } = await supabase.storage
    .from(BUCKET)
    .download(document.storage_path);
  if (downloadError || !file) {
    throw new Error(
      downloadError?.message ?? "The file could not be downloaded.",
    );
  }

  const base64 = toBase64(new Uint8Array(await file.arrayBuffer()));
  const client = new Anthropic({ apiKey });

  if (jobType === "doc_summary") {
    return await summarise(client, base64);
  }

  const isLease = jobType === "lease_extraction";
  const schema = isLease ? LEASE_SCHEMA : WARRANTY_SCHEMA;
  const paths = isLease ? LEASE_CITED_PATHS : WARRANTY_CITED_PATHS;

  // Pass 1 — structured output, no citations (the two cannot coexist).
  const pass1 = await createMessage(client, {
    model: EXTRACTION_MODEL,
    max_tokens: MAX_TOKENS,
    system: EXTRACTION_PASS1_SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          documentBlock(base64, false),
          { type: "text", text: isLease ? LEASE_PASS1_USER : WARRANTY_PASS1_USER },
        ],
      },
    ],
    output_config: { format: { type: "json_schema", schema } },
  });
  assertNotRefused(pass1, "pass 1");

  const parsed = parseJsonReply(textOf(pass1));
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The model did not return an extraction object.");
  }
  const result = parsed as Record<string, unknown>;
  for (const key of (schema.required as string[]) ?? []) {
    if (!(key in result)) {
      throw new Error(`The extraction is missing "${key}".`);
    }
  }

  // Pass 2 — citations on, no schema. Verdicts and page anchors, not shape.
  //
  // The whole pass is best-effort: a pass-1 answer that survives the round
  // trip is worth keeping even if the audit itself fails or is refused. The
  // fields simply keep their pass-1 value and confidence, which is what
  // "pass 2 wins where present" means when it is not present.
  let citations: ModelCitation[] = [];
  try {
    const pass2 = await createMessage(client, {
      model: EXTRACTION_MODEL,
      max_tokens: MAX_TOKENS,
      system: EXTRACTION_PASS2_SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            documentBlock(base64, true),
            {
              type: "text",
              text: buildPass2User(
                isLease ? "lease" : "warranty",
                result,
                paths,
              ),
            },
          ],
        },
      ],
    });
    assertNotRefused(pass2, "pass 2");

    citations = citationsOf(pass2);
    mergeVerdicts(result, parseJsonReply(textOf(pass2)), paths, citations);
  } catch {
    // Keep the pass-1 result exactly as it is.
  }

  return {
    result,
    extractedText: extractedTextFrom(citations, ""),
    summary: null,
    model: pass1.model ?? EXTRACTION_MODEL,
  };
}

async function summarise(
  client: Anthropic,
  base64: string,
): Promise<ExtractionOutcome> {
  const response = await createMessage(client, {
    model: EXTRACTION_MODEL,
    max_tokens: MAX_TOKENS,
    system: DOC_SUMMARY_SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          documentBlock(base64, true),
          { type: "text", text: DOC_SUMMARY_USER },
        ],
      },
    ],
  });
  assertNotRefused(response, "summary");

  const text = textOf(response);
  if (text === "") throw new Error("The model returned an empty summary.");

  const { summary, facts } = parseDocSummary(text);
  const citations = citationsOf(response);

  return {
    result: { summary, facts },
    extractedText: extractedTextFrom(citations, facts || text),
    summary: summary || null,
    model: response.model ?? EXTRACTION_MODEL,
  };
}
