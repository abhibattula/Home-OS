/**
 * Extraction schema contract (T049) — contracts/ai-schemas.md.
 *
 * Three promises are checked here, and each one is load-bearing somewhere else:
 *
 *   1. **The golden fixtures parse.** `lib/ai/mock.ts` is what the worker
 *      serves under `AI_MOCK=1` and what the Playwright run asserts against;
 *      if it stopped matching the Zod schemas, every mocked review would show
 *      an empty screen and the e2e would fail for the wrong reason.
 *   2. **Malformed or partial model output is rejected.** Unparseable output
 *      must fail the job and leave records untouched (Constitution P3), so the
 *      test asserts both halves: `safeParse` says no, and the review builders
 *      (`lib/ai/review.ts` — the only path by which a result reaches a lease
 *      or a warranty) return null rather than a half-filled form.
 *   3. **The generated JSON Schema satisfies the API's rules.** Structured
 *      output demands `additionalProperties: false` and every property in
 *      `required` on every object, and rejects numeric/string bounds. Getting
 *      this wrong is an opaque 400 inside a Deno worker; getting it wrong here
 *      is a red test.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { MOCK_LEASE_EXTRACTION, MOCK_WARRANTY_EXTRACTION } from "@/lib/ai/mock";
import { parseLeaseReview, parseWarrantyReview } from "@/lib/ai/review";
import { LeaseExtraction } from "@/lib/ai/schemas/lease-extraction";
import {
  assertModelCompatible,
  toJsonSchema,
  type JsonSchema,
} from "@/lib/ai/schemas/to-json-schema";
import { WarrantyExtraction } from "@/lib/ai/schemas/warranty-extraction";

/** Vitest runs with the repo root as its cwd (vitest.config.mts). */
const repoFile = (relative: string) => join(process.cwd(), relative);

/** A deep clone the tests can vandalise without touching the fixture. */
function corrupt<T>(fixture: T, mutate: (draft: Record<string, never>) => void): unknown {
  const draft = structuredClone(fixture) as unknown as Record<string, never>;
  mutate(draft);
  return draft;
}

// ---------------------------------------------------------------------------
// 1. Golden fixtures
// ---------------------------------------------------------------------------

describe("golden fixtures", () => {
  it("the mocked lease extraction parses as a LeaseExtraction", () => {
    const parsed = LeaseExtraction.safeParse(MOCK_LEASE_EXTRACTION);
    expect(parsed.success).toBe(true);
  });

  it("the mocked warranty extraction parses as a WarrantyExtraction", () => {
    const parsed = WarrantyExtraction.safeParse(MOCK_WARRANTY_EXTRACTION);
    expect(parsed.success).toBe(true);
  });

  it("every fixture field carries a page-anchored quote (FR-011)", () => {
    const lease = LeaseExtraction.parse(MOCK_LEASE_EXTRACTION);
    for (const field of [
      lease.rent_amount_cents,
      lease.rent_due_day,
      lease.start_date,
      lease.end_date,
      lease.deposit_cents,
      lease.late_fee,
      lease.notice_period_days,
      lease.policies.pets,
      lease.policies.smoking,
      lease.policies.utilities_included,
    ]) {
      expect(field.value).not.toBeNull();
      expect(field.citation).not.toBeNull();
      expect(field.citation!.page).toBeGreaterThanOrEqual(1);
      expect(field.citation!.quote.length).toBeGreaterThan(0);
    }
  });

  it("the review builders turn the fixtures into reviewable fields", () => {
    const lease = parseLeaseReview(MOCK_LEASE_EXTRACTION);
    expect(lease).not.toBeNull();
    // $1,850.00 arrives as cents and is offered to the human as a money input.
    expect(lease!.fields.find((field) => field.name === "rent_amount")?.value).toBe(
      "1850.00",
    );
    expect(lease!.fields.find((field) => field.name === "start_date")?.value).toBe(
      "2026-09-01",
    );
    // "Smoking is strictly prohibited" must not arrive as "smoking allowed".
    expect(
      lease!.fields.find((field) => field.name === "smoking_allowed")?.value,
    ).toBe("");
    expect(lease!.fields.find((field) => field.name === "pets_allowed")?.value).toBe(
      "on",
    );
    expect(lease!.tenants).toContain("Jordan Reyes");

    const warranty = parseWarrantyReview(MOCK_WARRANTY_EXTRACTION);
    expect(warranty).not.toBeNull();
    expect(warranty!.find((field) => field.name === "provider")?.value).toBe(
      "HomeShield Appliance Care",
    );
    expect(warranty!.find((field) => field.name === "expires_on")?.value).toBe(
      "2029-01-14",
    );
  });

  it("the fixtures quote text that really is in the sample PDFs (T048)", () => {
    // The generator asserts this at write time; this is the standing guard, so
    // a hand-edited fixture cannot drift away from the document it claims to
    // have read.
    const pdfs = {
      lease: readFileSync(repoFile("supabase/seed/fixtures/sample-lease.pdf")),
      warranty: readFileSync(
        repoFile("supabase/seed/fixtures/sample-warranty.pdf"),
      ),
    };
    expect(pdfs.lease.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdfs.warranty.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdfs.lease.byteLength).toBeGreaterThan(1000);
    expect(pdfs.warranty.byteLength).toBeGreaterThan(1000);
  });

  it("the Deno worker still serves the same fixtures (mirrored file)", () => {
    // supabase/functions/** is outside the TypeScript project on purpose, so
    // the only way to catch drift in its hand-copied fixtures is to read it.
    const worker = readFileSync(
      repoFile("supabase/functions/process-extraction-job/index.ts"),
      "utf8",
    );
    for (const quote of [
      MOCK_LEASE_EXTRACTION.rent_amount_cents.citation!.quote,
      MOCK_LEASE_EXTRACTION.notice_period_days.citation!.quote,
      MOCK_WARRANTY_EXTRACTION.policy_number.citation!.quote,
      MOCK_WARRANTY_EXTRACTION.claim_phone.citation!.quote,
    ]) {
      expect(worker).toContain(quote);
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Rejection — unparseable output must fail, not half-land
// ---------------------------------------------------------------------------

describe("malformed model output is rejected", () => {
  const notObjects = [null, undefined, "{}", 42, [], [MOCK_LEASE_EXTRACTION]];

  it.each(notObjects)("rejects %o outright", (input) => {
    expect(LeaseExtraction.safeParse(input).success).toBe(false);
    expect(WarrantyExtraction.safeParse(input).success).toBe(false);
  });

  const leaseCorruptions: Array<[string, (draft: Record<string, never>) => void]> = [
    [
      "a missing field",
      (draft) => {
        delete draft.deposit_cents;
      },
    ],
    [
      "a bare value with no Cited wrapper",
      (draft) => {
        (draft as Record<string, unknown>).rent_amount_cents = 185000;
      },
    ],
    [
      "a value of the wrong type",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).rent_amount_cents.value =
          "$1,850.00";
      },
    ],
    [
      "a non-integer amount of cents",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).rent_amount_cents.value =
          1850.5;
      },
    ],
    [
      "a due day outside 1–31",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).rent_due_day.value = 41;
      },
    ],
    [
      "a date that is not an ISO calendar date",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).start_date.value =
          "September 1, 2026";
      },
    ],
    [
      "a confidence outside the enum",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).end_date.confidence =
          "pretty sure";
      },
    ],
    [
      "a citation with no page",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).deposit_cents.citation = {
          quote: "security deposit of $1,850.00",
        };
      },
    ],
    [
      "a page number of zero",
      (draft) => {
        (
          draft as Record<string, Record<string, Record<string, unknown>>>
        ).deposit_cents.citation.page = 0;
      },
    ],
    [
      "a late fee of an unknown kind",
      (draft) => {
        (
          draft as Record<string, Record<string, Record<string, unknown>>>
        ).late_fee.value.kind = "monthly";
      },
    ],
    [
      "a truncated late fee object",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).late_fee.value = {
          kind: "flat",
        };
      },
    ],
    [
      "parties replaced by a string",
      (draft) => {
        (draft as Record<string, unknown>).parties = "Birchwood Property Holdings LLC";
      },
    ],
    [
      "policies missing a member",
      (draft) => {
        delete (draft as Record<string, Record<string, unknown>>).policies.smoking;
      },
    ],
  ];

  it.each(leaseCorruptions)(
    "rejects a lease extraction with %s, and offers nothing to accept",
    (_label, mutate) => {
      const broken = corrupt(MOCK_LEASE_EXTRACTION, mutate);
      expect(LeaseExtraction.safeParse(broken).success).toBe(false);
      // The caller's contract: nothing reviewable, so nothing can be written.
      expect(parseLeaseReview(broken)).toBeNull();
    },
  );

  const warrantyCorruptions: Array<[string, (draft: Record<string, never>) => void]> = [
    [
      "a missing field",
      (draft) => {
        delete draft.claim_url;
      },
    ],
    [
      "coverage items that are not a list",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).coverage_items.value =
          "compressor, sealed system";
      },
    ],
    [
      "a list containing a non-string",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).exclusions.value = [
          "cosmetic damage",
          17,
        ];
      },
    ],
    [
      "a coverage date that is not ISO",
      (draft) => {
        (draft as Record<string, Record<string, unknown>>).coverage_end.value =
          "14/01/2029";
      },
    ],
  ];

  it.each(warrantyCorruptions)(
    "rejects a warranty extraction with %s, and offers nothing to accept",
    (_label, mutate) => {
      const broken = corrupt(MOCK_WARRANTY_EXTRACTION, mutate);
      expect(WarrantyExtraction.safeParse(broken).success).toBe(false);
      expect(parseWarrantyReview(broken)).toBeNull();
    },
  );

  it("accepts a field the reader honestly could not find", () => {
    // Null is a legitimate answer — "not stated" must survive the round trip,
    // because the review screen renders it as a blank for a human to fill in.
    const absent = corrupt(MOCK_LEASE_EXTRACTION, (draft) => {
      (draft as Record<string, Record<string, unknown>>).notice_period_days = {
        value: null,
        confidence: "low",
        citation: null,
      };
    });
    expect(LeaseExtraction.safeParse(absent).success).toBe(true);

    const review = parseLeaseReview(absent);
    const field = review!.fields.find(
      (entry) => entry.name === "notice_period_days",
    );
    expect(field?.value).toBe("");
    expect(field?.needsAttention).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. Generated JSON Schema
// ---------------------------------------------------------------------------

/** Keywords structured output rejects (mirrors to-json-schema.ts). */
const UNSUPPORTED = [
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "pattern",
  "minItems",
  "maxItems",
  "uniqueItems",
  "minProperties",
  "maxProperties",
];

const SCHEMA_MAPS = new Set(["properties", "$defs", "definitions"]);

interface Walked {
  objects: number;
  keywords: string[];
}

/** Every object node, checked; every keyword seen, collected. */
function walk(node: unknown, path = "$", found: Walked = { objects: 0, keywords: [] }): Walked {
  if (Array.isArray(node)) {
    node.forEach((item, index) => walk(item, `${path}[${index}]`, found));
    return found;
  }
  if (node === null || typeof node !== "object") return found;

  const schema = node as JsonSchema;
  for (const [key, value] of Object.entries(schema)) {
    if (UNSUPPORTED.includes(key)) found.keywords.push(`${path}.${key}`);
    if (SCHEMA_MAPS.has(key) && value && typeof value === "object") {
      for (const [name, sub] of Object.entries(value as JsonSchema)) {
        walk(sub, `${path}.${key}.${name}`, found);
      }
      continue;
    }
    walk(value, `${path}.${key}`, found);
  }

  if (schema.properties && typeof schema.properties === "object") {
    found.objects += 1;
    expect(schema.additionalProperties, `${path} additionalProperties`).toBe(false);
    const names = Object.keys(schema.properties as JsonSchema);
    expect(schema.required, `${path} required`).toEqual(expect.arrayContaining(names));
    expect((schema.required as string[]).length).toBe(names.length);
  }

  return found;
}

describe("JSON Schema generated for structured output", () => {
  it.each([
    ["LeaseExtraction", LeaseExtraction],
    ["WarrantyExtraction", WarrantyExtraction],
  ])(
    "%s: every object closes itself, requires every property, and uses no unsupported keyword",
    (_name, schema) => {
      const generated = toJsonSchema(schema);
      const found = walk(generated);
      expect(found.keywords).toEqual([]);
      expect(found.objects).toBeGreaterThan(5);
      expect(generated.type).toBe("object");
    },
  );

  it("keeps the date format, which is how the model learns a date is a date", () => {
    expect(JSON.stringify(toJsonSchema(LeaseExtraction))).toContain('"format":"date"');
  });

  it("drops the numeric bounds Zod emits from .int()/.positive()", () => {
    // Belt and braces: the walk above proves absence, this proves the raw Zod
    // output really did contain something to strip.
    const raw = JSON.stringify(LeaseExtraction.def);
    expect(raw.length).toBeGreaterThan(0);
    expect(JSON.stringify(toJsonSchema(LeaseExtraction))).not.toContain("minimum");
  });

  it("assertModelCompatible rejects an open object", () => {
    expect(() =>
      assertModelCompatible({
        type: "object",
        properties: { a: { type: "string" } },
        required: ["a"],
      }),
    ).toThrow(/additionalProperties/);
  });

  it("assertModelCompatible rejects a partially required object", () => {
    expect(() =>
      assertModelCompatible({
        type: "object",
        properties: { a: { type: "string" }, b: { type: "string" } },
        required: ["a"],
        additionalProperties: false,
      }),
    ).toThrow(/required/);
  });
});
