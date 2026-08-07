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
 * STUB STATUS: the local types here hand-mirror contracts/ai-schemas.md rather
 * than being z.infer<> of lib/ai/schemas/* (the fixtures parse cleanly against
 * those today), and T052/T071 still owe triage + the scripted assistant model.
 *
 * ⚠️ MOCK_LEASE_EXTRACTION and MOCK_WARRANTY_EXTRACTION are mirrored in
 *    supabase/functions/process-extraction-job/index.ts, which serves them
 *    when the worker runs with AI_MOCK=1. Deno cannot import from the Next app
 *    tree, so the worker carries a copy — change both together, or a mocked
 *    upload and a mocked assertion will quietly disagree.
 */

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
// TODO(T052): route through the TriageResult Zod schema once it exists.
// ---------------------------------------------------------------------------

export interface MockTriageResult {
  category:
    | "plumbing"
    | "electrical"
    | "hvac"
    | "appliance"
    | "structural"
    | "pest"
    | "landscaping"
    | "safety"
    | "other";
  urgency: "emergency" | "high" | "medium" | "low";
  likely_cause: string;
  diy_feasible: boolean;
  suggested_next_steps: string[];
  questions_for_reporter: string[];
}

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
