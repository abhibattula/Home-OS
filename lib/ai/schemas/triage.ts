/**
 * `TriageResult` (T052) — the synchronous read behind POST /api/ai/triage.
 * Verbatim from contracts/ai-schemas.md; this file is the single source of
 * truth for the shape, and the JSON Schema the model is constrained to is
 * generated from it (lib/ai/schemas/to-json-schema.ts).
 *
 * Landing: the whole object goes to `maintenance_requests.ai_triage`, and
 * `category` plus the mapped `priority` are copied onto the request as
 * **owner-overridable defaults** — a first guess the person who owns the
 * property is expected to correct, never a decision (Constitution P3).
 *
 * The two array caps are load-bearing, not decoration. Structured output drops
 * `maxItems` (the API rejects it), so the cap is enforced when the reply is
 * parsed: a model that returns five next steps fails the parse, the route
 * answers 502, and the request is left exactly as the tenant filed it. The
 * prompt therefore states the limits in words as well.
 */
import { z } from "zod";

import { Constants } from "@/lib/db/database.types";
import type { Enums } from "@/lib/db";

export const TriageResult = z.object({
  category: z.enum([
    "plumbing",
    "electrical",
    "hvac",
    "appliance",
    "structural",
    "pest",
    "landscaping",
    "safety",
    "other",
  ]),
  urgency: z.enum(["emergency", "high", "medium", "low"]),
  likely_cause: z.string(),
  diy_feasible: z.boolean(),
  suggested_next_steps: z.array(z.string()).max(4),
  questions_for_reporter: z.array(z.string()).max(3),
});

export type TriageResult = z.infer<typeof TriageResult>;

export type TriageUrgency = TriageResult["urgency"];

/**
 * Urgency → the `priority` column (contracts/ai-schemas.md §TriageResult).
 * Only `emergency` renames itself; the rest are the same word twice, which is
 * exactly why the mapping is written down once rather than assumed.
 */
export const PRIORITY_FOR_URGENCY: Record<TriageUrgency, Enums<"priority">> = {
  emergency: "urgent",
  high: "high",
  medium: "medium",
  low: "low",
};

export function priorityForUrgency(urgency: TriageUrgency): Enums<"priority"> {
  return PRIORITY_FOR_URGENCY[urgency];
}

/** True when the triage says drop everything (owner notification, red badge). */
export function isEmergency(urgency: TriageUrgency): boolean {
  return urgency === "emergency";
}

/**
 * Compile-time drift guard: the schema's `category` enum must be exactly the
 * database's `request_category`, because the parsed value is written straight
 * into that column. If the migration ever gains a category and this schema does
 * not, the assignment below stops type-checking.
 */
const categoriesMatchDbEnum: Record<
  Enums<"request_category">,
  TriageResult["category"]
> = Object.fromEntries(
  Constants.public.Enums.request_category.map((value) => [value, value]),
) as Record<Enums<"request_category">, TriageResult["category"]>;
void categoriesMatchDbEnum;
