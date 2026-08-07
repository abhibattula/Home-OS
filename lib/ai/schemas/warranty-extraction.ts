/**
 * `WarrantyExtraction` (T042) — job_type `warranty_extraction`.
 * Verbatim from contracts/ai-schemas.md.
 *
 * Landing: on Accept, creates or updates a `warranties` row for the appliance
 * and stamps `extraction_job_id`.
 *
 * ⚠️ Mirrored in supabase/functions/process-extraction-job/index.ts
 *    (WARRANTY_JSON_SCHEMA). Deno cannot import from the Next app tree, so the
 *    worker carries a hand-written copy — change both together.
 */
import { z } from "zod";

import { Cited } from "@/lib/ai/schemas/cited";

export const WarrantyExtraction = z.object({
  provider: Cited(z.string()),
  policy_number: Cited(z.string()),
  coverage_start: Cited(z.string().date()),
  coverage_end: Cited(z.string().date()),
  coverage_items: Cited(z.array(z.string())),
  exclusions: Cited(z.array(z.string())),
  claim_phone: Cited(z.string()),
  claim_url: Cited(z.string()),
});

export type WarrantyExtraction = z.infer<typeof WarrantyExtraction>;

/** Every field is `Cited`, so pass 2 may verify all of them. */
export const WARRANTY_CITED_PATHS = [
  "provider",
  "policy_number",
  "coverage_start",
  "coverage_end",
  "coverage_items",
  "exclusions",
  "claim_phone",
  "claim_url",
] as const;
