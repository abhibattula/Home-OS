/**
 * Extraction result -> review fields (T046, FR-011).
 *
 * The review screen and the Accept actions both read this file, which is what
 * keeps them honest: the input the human edits and the column the value lands
 * in are described in one place, next to the quote that justifies it.
 *
 * Three rules shape everything here:
 *
 *   1. **Parse before showing.** `extraction_jobs.result` is model output that
 *      has been sitting in a jsonb column; it is parsed with the same Zod
 *      schema the worker was constrained by, and a result that does not parse
 *      is treated as no result at all (Constitution P3 — unparseable output
 *      fails, records stay untouched).
 *   2. **A value the reader did not find, or is unsure of, is marked.** Blank
 *      and low-confidence fields carry `needsAttention` so the screen can make
 *      them obviously a human's job rather than hiding them among the rest.
 *   3. **Nothing is invented on the way through.** Where the document's shape
 *      does not match the app's (a percentage late fee against a cents column,
 *      a pet sentence against a boolean), the derived value is pre-filled as a
 *      suggestion and the hint says what it was derived from — the human is
 *      the one who decides.
 */
import type { Citation, Confidence, CitedValue } from "@/lib/ai/schemas/cited";
import { LeaseExtraction } from "@/lib/ai/schemas/lease-extraction";
import { WarrantyExtraction } from "@/lib/ai/schemas/warranty-extraction";

/** How the review screen renders (and the accept action parses) a field. */
export type ReviewFieldKind =
  | "money"
  | "number"
  | "date"
  | "text"
  | "textarea"
  | "checkbox";

export interface ReviewField {
  /** Form field name — the accept action reads exactly this. */
  name: string;
  label: string;
  kind: ReviewFieldKind;
  /** Pre-filled input value; "on" or "" for a checkbox. */
  value: string;
  confidence: Confidence;
  citation: Citation | null;
  /** Why this value looks the way it does, when that is not obvious. */
  hint?: string;
  /** Blank or low-confidence: the screen makes these stand out. */
  needsAttention: boolean;
}

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  high: "Stated plainly",
  medium: "Read indirectly",
  low: "Unsure",
};

// ---------------------------------------------------------------------------
// Field construction
// ---------------------------------------------------------------------------

function build(
  spec: Omit<ReviewField, "confidence" | "citation" | "needsAttention"> & {
    cited: CitedValue<unknown> | null;
  },
): ReviewField {
  const { cited, ...rest } = spec;
  return {
    ...rest,
    confidence: cited?.confidence ?? "medium",
    citation: cited?.citation ?? null,
    needsAttention:
      cited !== null && (cited.value === null || cited.confidence === "low"),
  };
}

/** 185000 -> "1850.00"; null -> "". */
function centsToInput(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

function numberToInput(value: number | null): string {
  return value === null ? "" : String(value);
}

function stringToInput(value: string | null): string {
  return value ?? "";
}

function listToInput(value: string[] | null): string {
  return value === null ? "" : value.join(", ");
}

/**
 * A permission sentence turned into the boolean the lease row stores. The
 * quote stays on screen beside the checkbox, because "One cat permitted with a
 * $250 deposit" is a great deal more than a tick — this is a starting position
 * for the reviewer, not a reading of the lease.
 */
const FORBIDDING = /\b(no|not|never|non)\b|prohibit|forbid|ban(?:ned)?|disallow/i;

function permits(sentence: string | null): boolean {
  if (sentence === null || sentence.trim() === "") return false;
  return !FORBIDDING.test(sentence);
}

// ---------------------------------------------------------------------------
// Lease
// ---------------------------------------------------------------------------

export interface LeaseReview {
  fields: ReviewField[];
  /** Read for information only — occupants are managed on the lease itself. */
  landlord: string | null;
  tenants: string[];
}

/**
 * A late fee written as a percentage against a column that stores cents. The
 * conversion needs the rent, so it is only offered when the rent came through
 * too; otherwise the field is left blank for the human to fill in.
 */
function lateFeeCents(
  fee: { kind: "flat" | "percent"; amount: number } | null,
  rentCents: number | null,
): { value: string; hint?: string } {
  if (fee === null) return { value: "" };
  if (fee.kind === "flat") return { value: centsToInput(Math.round(fee.amount)) };
  if (rentCents === null) {
    return {
      value: "",
      hint: `The lease states ${fee.amount}% of rent — enter the amount once the rent is right.`,
    };
  }
  return {
    value: centsToInput(Math.round((rentCents * fee.amount) / 100)),
    hint: `${fee.amount}% of ${centsToInput(rentCents)} — check it.`,
  };
}

/** Parsed lease extraction as review fields, or null when it will not parse. */
export function parseLeaseReview(result: unknown): LeaseReview | null {
  const parsed = LeaseExtraction.safeParse(result);
  if (!parsed.success) return null;
  const lease = parsed.data;

  const lateFee = lateFeeCents(lease.late_fee.value, lease.rent_amount_cents.value);
  const petSentence = lease.policies.pets.value;
  const smokingSentence = lease.policies.smoking.value;
  const notes = [petSentence, smokingSentence]
    .filter((sentence): sentence is string => Boolean(sentence?.trim()))
    .join("\n");

  return {
    landlord: lease.parties.landlord,
    tenants: lease.parties.tenants,
    fields: [
      build({
        name: "rent_amount",
        label: "Rent",
        kind: "money",
        value: centsToInput(lease.rent_amount_cents.value),
        cited: lease.rent_amount_cents,
      }),
      build({
        name: "rent_due_day",
        label: "Due day of the month",
        kind: "number",
        value: numberToInput(lease.rent_due_day.value),
        cited: lease.rent_due_day,
      }),
      build({
        name: "start_date",
        label: "Start date",
        kind: "date",
        value: stringToInput(lease.start_date.value),
        cited: lease.start_date,
      }),
      build({
        name: "end_date",
        label: "End date",
        kind: "date",
        value: stringToInput(lease.end_date.value),
        cited: lease.end_date,
      }),
      build({
        name: "deposit",
        label: "Security deposit",
        kind: "money",
        value: centsToInput(lease.deposit_cents.value),
        cited: lease.deposit_cents,
      }),
      build({
        name: "late_fee",
        label: "Late fee",
        kind: "money",
        value: lateFee.value,
        hint: lateFee.hint,
        cited: lease.late_fee,
      }),
      build({
        name: "late_fee_grace_days",
        label: "Grace period (days)",
        kind: "number",
        value: numberToInput(lease.late_fee.value?.grace_days ?? null),
        cited: lease.late_fee,
      }),
      build({
        name: "notice_period_days",
        label: "Notice period (days)",
        kind: "number",
        value: numberToInput(lease.notice_period_days.value),
        cited: lease.notice_period_days,
      }),
      build({
        name: "pets_allowed",
        label: "Pets allowed",
        kind: "checkbox",
        value: permits(petSentence) ? "on" : "",
        hint: petSentence ?? undefined,
        cited: lease.policies.pets,
      }),
      build({
        name: "smoking_allowed",
        label: "Smoking allowed",
        kind: "checkbox",
        value: permits(smokingSentence) ? "on" : "",
        hint: smokingSentence ?? undefined,
        cited: lease.policies.smoking,
      }),
      build({
        name: "utilities_included",
        label: "Utilities included",
        kind: "text",
        value: listToInput(lease.policies.utilities_included.value),
        cited: lease.policies.utilities_included,
      }),
      build({
        name: "policy_notes",
        label: "Other terms",
        kind: "textarea",
        value: notes,
        hint: "Kept on the lease as written — edit or clear it.",
        cited: null,
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Warranty
// ---------------------------------------------------------------------------

/** Parsed warranty extraction as review fields, or null when unparseable. */
export function parseWarrantyReview(result: unknown): ReviewField[] | null {
  const parsed = WarrantyExtraction.safeParse(result);
  if (!parsed.success) return null;
  const warranty = parsed.data;

  return [
    build({
      name: "provider",
      label: "Provider",
      kind: "text",
      value: stringToInput(warranty.provider.value),
      cited: warranty.provider,
    }),
    build({
      name: "policy_number",
      label: "Policy number",
      kind: "text",
      value: stringToInput(warranty.policy_number.value),
      cited: warranty.policy_number,
    }),
    build({
      name: "starts_on",
      label: "Coverage starts",
      kind: "date",
      value: stringToInput(warranty.coverage_start.value),
      cited: warranty.coverage_start,
    }),
    build({
      name: "expires_on",
      label: "Coverage ends",
      kind: "date",
      value: stringToInput(warranty.coverage_end.value),
      hint: "Leave blank for lifetime cover.",
      cited: warranty.coverage_end,
    }),
    build({
      name: "coverage_items",
      label: "Covered",
      kind: "text",
      value: listToInput(warranty.coverage_items.value),
      cited: warranty.coverage_items,
    }),
    build({
      name: "exclusions",
      label: "Not covered",
      kind: "text",
      value: listToInput(warranty.exclusions.value),
      cited: warranty.exclusions,
    }),
    build({
      name: "claim_phone",
      label: "Claim phone",
      kind: "text",
      value: stringToInput(warranty.claim_phone.value),
      cited: warranty.claim_phone,
    }),
    build({
      name: "claim_url",
      label: "Claim link",
      kind: "text",
      value: stringToInput(warranty.claim_url.value),
      cited: warranty.claim_url,
    }),
  ];
}

/**
 * The `coverage.notes` an accepted warranty carries: what the plan covers,
 * what it does not, and who to ring — one editable block on the appliance
 * page, assembled from the four reviewed fields.
 */
export function warrantyCoverageNotes(values: {
  coverage_items: string;
  exclusions: string;
  claim_phone: string;
  claim_url: string;
}): string | null {
  const lines: string[] = [];
  if (values.coverage_items.trim()) lines.push(`Covers: ${values.coverage_items.trim()}`);
  if (values.exclusions.trim()) lines.push(`Excludes: ${values.exclusions.trim()}`);

  const claim = [values.claim_phone.trim(), values.claim_url.trim()].filter(Boolean);
  if (claim.length > 0) lines.push(`Claims: ${claim.join(" · ")}`);

  return lines.length > 0 ? lines.join("\n") : null;
}
