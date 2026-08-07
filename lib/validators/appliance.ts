/**
 * Appliance, warranty and maintenance-schedule validators (T033, FR-011).
 * Shared by the appliance forms now and the warranty-extraction review plus
 * the assistant write-tools later (Constitution: validators are shared).
 *
 * Mirrors supabase/migrations/0005_assets_docs_money.sql exactly: every
 * appliance column except `name` is optional, money is integer cents,
 * `coverage` is free-form jsonb (this schema is the app's agreed shape for
 * it), and the database's own `warranties_dates_ordered` check is restated
 * here so the dialog catches it before a round trip.
 *
 * The two derived facts every appliance screen renders — how old the thing is
 * against its expected life, and whether anything still covers it — live here
 * too, so the list card, the detail page and (later) the cron reminder all
 * compute them the same way.
 */
import { z } from "zod";

import { daysBetween, todayIso } from "@/lib/utils/dates";
import {
  isoDate,
  nonNegativeCents,
  optionalIsoDate,
  optionalText,
  optionalUuid,
  recurrence,
  uuid,
} from "@/lib/validators/common";

const optionalCents = nonNegativeCents
  .nullish()
  .transform((value) => value ?? null);

// ---------------------------------------------------------------------------
// Appliance
// ---------------------------------------------------------------------------

const applianceFields = z.object({
  name: z
    .string({ error: "Give the appliance a name." })
    .trim()
    .min(1, "Give the appliance a name.")
    .max(120, "Keep the name under 120 characters."),
  brand: optionalText(120),
  model_number: optionalText(120),
  serial_number: optionalText(120),
  purchase_date: optionalIsoDate,
  purchase_price_cents: optionalCents,
  expected_lifespan_years: z
    .number()
    .int("Expected life must be a whole number of years.")
    .min(1, "Expected life must be at least one year.")
    .max(100, "Expected life must be under 100 years.")
    .nullish()
    .transform((value) => value ?? null),
  room_id: optionalUuid,
  unit_id: optionalUuid,
  manual_document_id: optionalUuid,
});

export const applianceCreate = applianceFields.extend({ propertyId: uuid });

/** Updates address a row by id — RLS resolves the property, so it is omitted. */
export const applianceUpdate = applianceFields
  .partial()
  .extend({ id: uuid });

export type ApplianceCreate = z.infer<typeof applianceCreate>;
export type ApplianceUpdate = z.infer<typeof applianceUpdate>;

// ---------------------------------------------------------------------------
// Warranty — `coverage` jsonb keeps what the policy actually covers
// ---------------------------------------------------------------------------

export const warrantyCoverage = z.object({
  notes: optionalText(2000),
});

export type WarrantyCoverage = z.infer<typeof warrantyCoverage>;

export const DEFAULT_WARRANTY_COVERAGE: WarrantyCoverage = { notes: null };

/** Read a warranty's jsonb coverage back into the typed shape. */
export function parseWarrantyCoverage(value: unknown): WarrantyCoverage {
  const parsed = warrantyCoverage.safeParse(value ?? {});
  return parsed.success ? parsed.data : DEFAULT_WARRANTY_COVERAGE;
}

const warrantyFields = z.object({
  provider: z
    .string({ error: "Who provides the cover?" })
    .trim()
    .min(1, "Who provides the cover?")
    .max(120, "Keep the provider under 120 characters."),
  policy_number: optionalText(120),
  starts_on: optionalIsoDate,
  expires_on: optionalIsoDate,
  coverage: warrantyCoverage,
  document_id: optionalUuid,
});

/** Restates the DB's `warranties_dates_ordered` check for the dialog. */
function warrantyShapeProblems(value: {
  starts_on?: string | null;
  expires_on?: string | null;
}): Array<{ message: string; path: string[] }> {
  if (value.starts_on && value.expires_on && value.expires_on < value.starts_on) {
    return [
      {
        message: "The expiry date cannot be before the start date.",
        path: ["expires_on"],
      },
    ];
  }
  return [];
}

export const warrantyCreate = warrantyFields
  .extend({ applianceId: uuid })
  .check((ctx) => {
    for (const problem of warrantyShapeProblems(ctx.value)) {
      ctx.issues.push({
        code: "custom",
        message: problem.message,
        path: problem.path,
        input: ctx.value,
      });
    }
  });

export const warrantyUpdate = warrantyFields
  .partial()
  .extend({ id: uuid })
  .check((ctx) => {
    for (const problem of warrantyShapeProblems(ctx.value)) {
      ctx.issues.push({
        code: "custom",
        message: problem.message,
        path: problem.path,
        input: ctx.value,
      });
    }
  });

export type WarrantyCreate = z.infer<typeof warrantyCreate>;
export type WarrantyUpdate = z.infer<typeof warrantyUpdate>;

// ---------------------------------------------------------------------------
// Maintenance schedule — the cron materializes a task when next_due_on lands
// ---------------------------------------------------------------------------

const maintenanceScheduleFields = z.object({
  title: z
    .string({ error: "Give the job a name." })
    .trim()
    .min(1, "Give the job a name.")
    .max(160, "Keep the job name under 160 characters."),
  recurrence: recurrence.default("monthly"),
  next_due_on: isoDate,
  appliance_id: optionalUuid,
});

export const maintenanceScheduleCreate = maintenanceScheduleFields.extend({
  propertyId: uuid,
});

export const maintenanceScheduleUpdate = maintenanceScheduleFields
  .partial()
  .extend({ id: uuid });

export type MaintenanceScheduleCreate = z.infer<
  typeof maintenanceScheduleCreate
>;
export type MaintenanceScheduleUpdate = z.infer<
  typeof maintenanceScheduleUpdate
>;

/** Human labels for the recurrence enum, reused by every schedule surface. */
export const RECURRENCE_LABELS: Record<
  z.infer<typeof recurrence>,
  string
> = {
  none: "One-off",
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
};

// ---------------------------------------------------------------------------
// Derived facts: warranty status and appliance age
// ---------------------------------------------------------------------------

/** How close to expiry still counts as "expiring soon" (FR-011 reminders). */
export const WARRANTY_EXPIRING_WINDOW_DAYS = 60;

export type WarrantyStatus = "active" | "expiring" | "expired" | "none";

export const WARRANTY_STATUS_LABELS: Record<WarrantyStatus, string> = {
  active: "Under warranty",
  expiring: "Warranty expiring",
  expired: "Warranty expired",
  none: "No warranty",
};

export interface WarrantyDates {
  starts_on: string | null;
  expires_on: string | null;
}

/**
 * One warranty's standing. An open-ended policy (no expiry recorded) counts
 * as active — the alternative is nagging about cover that never lapses.
 */
export function warrantyStatusOf(
  warranty: WarrantyDates,
  today: string = todayIso(),
): Exclude<WarrantyStatus, "none"> {
  if (!warranty.expires_on) return "active";
  const days = daysBetween(today, warranty.expires_on);
  if (days < 0) return "expired";
  if (days <= WARRANTY_EXPIRING_WINDOW_DAYS) return "expiring";
  return "active";
}

const STATUS_RANK: Record<WarrantyStatus, number> = {
  active: 3,
  expiring: 2,
  expired: 1,
  none: 0,
};

/**
 * The chip an appliance card shows: the best standing across every policy on
 * it, because one live extended warranty makes an expired manufacturer one
 * irrelevant.
 */
export function warrantyStatus(
  warranties: WarrantyDates[],
  today: string = todayIso(),
): WarrantyStatus {
  let best: WarrantyStatus = "none";
  for (const warranty of warranties) {
    const status = warrantyStatusOf(warranty, today);
    if (STATUS_RANK[status] > STATUS_RANK[best]) best = status;
  }
  return best;
}

/** Days the cover still has to run, or null when it is open-ended. */
export function warrantyDaysLeft(
  warranty: WarrantyDates,
  today: string = todayIso(),
): number | null {
  return warranty.expires_on ? daysBetween(today, warranty.expires_on) : null;
}

const DAYS_PER_YEAR = 365.25;

export interface ApplianceAge {
  /** Fractional years since purchase (negative for a future purchase date). */
  years: number;
  /** Floor of `years` — what the card prints. */
  wholeYears: number;
  expectedYears: number | null;
  /** Years of expected life left; negative once overdue. Null without one. */
  yearsRemaining: number | null;
  /** The flag the list surfaces prominently (FR-011 age alerts). */
  pastExpected: boolean;
}

/**
 * Age against expected life. Null when no purchase date was recorded — an
 * appliance with no date is not "brand new", it is simply unknown, and the UI
 * says so rather than inventing a number.
 */
export function applianceAge(
  appliance: {
    purchase_date: string | null;
    expected_lifespan_years: number | null;
  },
  today: string = todayIso(),
): ApplianceAge | null {
  if (!appliance.purchase_date) return null;

  const years = daysBetween(appliance.purchase_date, today) / DAYS_PER_YEAR;
  const expectedYears = appliance.expected_lifespan_years;
  return {
    years,
    wholeYears: Math.max(0, Math.floor(years)),
    expectedYears,
    yearsRemaining: expectedYears === null ? null : expectedYears - years,
    pastExpected: expectedYears !== null && years >= expectedYears,
  };
}
