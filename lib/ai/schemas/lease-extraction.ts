/**
 * `LeaseExtraction` (T042) — job_type `lease_extraction`.
 * Verbatim from contracts/ai-schemas.md; this file is the single source of
 * truth for the shape, and the JSON Schema the model is constrained to is
 * generated from it (lib/ai/schemas/to-json-schema.ts).
 *
 * Landing: `extraction_jobs.result` -> review UI -> on Accept, the reviewed
 * values copy into `leases` columns and `extraction_job_id` is stamped.
 * Per-field edits before acceptance override the extracted values. Nothing
 * here ever writes a lease on its own (Constitution P3).
 *
 * ⚠️ Mirrored in supabase/functions/process-extraction-job/index.ts
 *    (LEASE_JSON_SCHEMA). Deno cannot import from the Next app tree, so the
 *    worker carries a hand-written copy — change both together.
 */
import { z } from "zod";

import { Cited } from "@/lib/ai/schemas/cited";

export const LeaseExtraction = z.object({
  rent_amount_cents: Cited(z.number().int().positive()),
  rent_due_day: Cited(z.number().int().min(1).max(31)),
  start_date: Cited(z.string().date()),
  end_date: Cited(z.string().date()),
  deposit_cents: Cited(z.number().int().nonnegative()),
  late_fee: Cited(
    z.object({
      kind: z.enum(["flat", "percent"]),
      amount: z.number().positive(),
      grace_days: z.number().int().nonnegative(),
    }),
  ),
  notice_period_days: Cited(z.number().int().nonnegative()),
  parties: z.object({
    landlord: z.string().nullable(),
    tenants: z.array(z.string()),
  }),
  policies: z.object({
    pets: Cited(z.string()),
    smoking: Cited(z.string()),
    utilities_included: Cited(z.array(z.string())),
  }),
});

export type LeaseExtraction = z.infer<typeof LeaseExtraction>;

/**
 * The `Cited` fields pass 2 may correct, addressed by the dotted path the
 * verification prompt uses. `parties` is deliberately absent: it carries no
 * citation, so there is nothing for the citation pass to verify.
 */
export const LEASE_CITED_PATHS = [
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
] as const;
