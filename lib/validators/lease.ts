/**
 * Lease validators (T032, FR-009/FR-010). Shared by the lease forms now and
 * the extraction review + assistant write-tools later.
 *
 * Mirrors supabase/migrations/0004_structure.sql: money in integer cents,
 * `rent_due_day` 1–31, `policies` is free-form jsonb (this schema is the
 * app's agreed shape for it), and occupants may have no account at all —
 * `display_name` is the only required tenant field.
 *
 * The database owns the two hard rules: `end_date >= start_date` and the
 * `leases_no_overlapping_active` exclusion constraint (a unit can never hold
 * two active leases with overlapping terms). Zod restates the first one
 * strictly (a lease must outlast its first day) so the form catches it before
 * a round trip; the overlap can only be known by the database, so
 * lib/db/leases.ts translates error 23P01 into a sentence.
 */
import { z } from "zod";

import {
  dayCount,
  dayOfMonth,
  isoDate,
  leaseStatus,
  nonNegativeCents,
  optionalText,
  uuid,
} from "@/lib/validators/common";
import type { LeaseStatus } from "@/lib/validators/common";

// ---------------------------------------------------------------------------
// Policies (jsonb) — the pets / smoking / utilities trio from data-model.md
// ---------------------------------------------------------------------------

export const leasePolicies = z.object({
  pets_allowed: z.boolean().default(false),
  smoking_allowed: z.boolean().default(false),
  utilities_included: optionalText(240),
  notes: optionalText(2000),
});

export type LeasePolicies = z.infer<typeof leasePolicies>;

export const DEFAULT_LEASE_POLICIES: LeasePolicies = {
  pets_allowed: false,
  smoking_allowed: false,
  utilities_included: null,
  notes: null,
};

/** Read a lease's jsonb policies back into the typed shape, defaults for gaps. */
export function parseLeasePolicies(value: unknown): LeasePolicies {
  const parsed = leasePolicies.safeParse(value ?? {});
  return parsed.success ? parsed.data : DEFAULT_LEASE_POLICIES;
}

// ---------------------------------------------------------------------------
// Occupants
// ---------------------------------------------------------------------------

export const leaseTenantInput = z.object({
  display_name: z
    .string({ error: "Give each occupant a name." })
    .trim()
    .min(1, "Give each occupant a name.")
    .max(120, "Keep occupant names under 120 characters."),
  email: z
    .email("Enter a valid occupant email address.")
    .nullish()
    .transform((value) => value ?? null),
  is_primary: z.boolean().default(false),
});

export type LeaseTenantInput = z.infer<typeof leaseTenantInput>;

// ---------------------------------------------------------------------------
// Lease
// ---------------------------------------------------------------------------

const leaseFields = z.object({
  propertyId: uuid,
  unitId: uuid,
  status: leaseStatus.default("draft"),
  start_date: isoDate,
  end_date: isoDate,
  rent_amount_cents: nonNegativeCents,
  rent_due_day: dayOfMonth,
  deposit_cents: nonNegativeCents,
  late_fee_cents: nonNegativeCents,
  late_fee_grace_days: dayCount,
  notice_period_days: dayCount,
  policies: leasePolicies,
  tenants: z
    .array(leaseTenantInput)
    .max(10, "Ten occupants is the limit on one lease.")
    .default([]),
});

/** Cross-field rules: end after start, at most one primary occupant. */
function leaseShapeProblems(value: {
  start_date?: string;
  end_date?: string;
  tenants?: LeaseTenantInput[];
}): Array<{ message: string; path: string[] }> {
  const problems: Array<{ message: string; path: string[] }> = [];
  if (value.start_date && value.end_date && value.end_date <= value.start_date) {
    problems.push({
      message: "The end date must be after the start date.",
      path: ["end_date"],
    });
  }
  if (value.tenants && value.tenants.filter((t) => t.is_primary).length > 1) {
    problems.push({
      message: "Only one occupant can be the primary tenant.",
      path: ["tenants"],
    });
  }
  return problems;
}

export const leaseCreate = leaseFields.check((ctx) => {
  for (const problem of leaseShapeProblems(ctx.value)) {
    ctx.issues.push({
      code: "custom",
      message: problem.message,
      path: problem.path,
      input: ctx.value,
    });
  }
});

/** Updates address a lease by id — RLS resolves the property, so it is omitted. */
export const leaseUpdate = leaseFields
  .omit({ propertyId: true })
  .partial()
  .extend({ id: uuid })
  .check((ctx) => {
    for (const problem of leaseShapeProblems(ctx.value)) {
      ctx.issues.push({
        code: "custom",
        message: problem.message,
        path: problem.path,
        input: ctx.value,
      });
    }
  });

export type LeaseCreate = z.infer<typeof leaseCreate>;
export type LeaseUpdate = z.infer<typeof leaseUpdate>;

// ---------------------------------------------------------------------------
// Status transitions — draft → active → ended, plus the renewal exit
// ---------------------------------------------------------------------------

export const LEASE_TRANSITIONS: Record<LeaseStatus, readonly LeaseStatus[]> = {
  draft: ["active"],
  active: ["ended", "renewed"],
  ended: [],
  renewed: [],
};

/** Button copy for each reachable target status. */
export const LEASE_TRANSITION_LABELS: Record<LeaseStatus, string> = {
  draft: "Return to draft",
  active: "Activate lease",
  ended: "End lease",
  renewed: "Mark renewed",
};

export function canTransitionLease(from: LeaseStatus, to: LeaseStatus): boolean {
  return LEASE_TRANSITIONS[from].includes(to);
}

export const leaseTransition = z.object({
  id: uuid,
  status: leaseStatus,
});
