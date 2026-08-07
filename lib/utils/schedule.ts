/**
 * Pure scheduling logic (T059/T065) — the rules the daily cron applies, with
 * no database and no clock of their own.
 *
 * Everything the materializer and the reminder pass decide comes from here, so
 * "a monthly schedule idle for three months produces three occurrences, once
 * each" and "a rent day of 31 lands on 28 February" are statements
 * tests/unit/materializer.test.ts can make about functions rather than about a
 * cron run nobody can reproduce.
 *
 * Dates are `YYYY-MM-DD` throughout and compare correctly as strings, which is
 * why the ordering below is written with `<=` on ISO text rather than with
 * Date arithmetic.
 */
import type { Enums } from "@/lib/db";

import {
  addDays,
  addMonthsClamped,
  daysBetween,
  daysInMonth,
  stepRecurrence,
} from "./dates";

// ---------------------------------------------------------------------------
// Recurrence catch-up
// ---------------------------------------------------------------------------

/**
 * Ceiling on how many missed occurrences one run will materialize for a single
 * item. A weekly schedule left alone for two years is 100+ tasks; dropping
 * that into somebody's list in one go is noise, and doing it inside one cron
 * invocation is a long job. What is left undone stays due, so the next night
 * picks up where this one stopped — the catch-up completes, it just does not
 * have to complete all at once.
 */
export const MAX_CATCH_UP_OCCURRENCES = 24;

export interface RecurringItem {
  /** The next date this item comes due (`maintenance_schedules.next_due_on`). */
  nextDueOn: string;
  recurrence: Enums<"recurrence">;
}

export interface DueOccurrences {
  /** Every date that has arrived, oldest first. Empty when nothing is due. */
  occurrences: string[];
  /** Where the item's cursor should be left. Unchanged when nothing is due. */
  nextDueOn: string;
  /** True when the cap stopped the catch-up short — more is still due. */
  truncated: boolean;
}

/**
 * Which occurrences of a recurring item have come due on or before `today`,
 * and where its cursor lands afterwards.
 *
 * The catch-up is the point: if nothing ran for three months, a monthly
 * schedule owes three occurrences, not one, and each of them is a separate
 * dated task. Exactly-once is not this function's job — it is the partial
 * unique index on `tasks (source, source_id, due_on)` (0005) and the
 * `expenses (generated_from_id, incurred_on)` index (0008) — but producing the
 * same list of dates on every run is, and it does that by deriving them purely
 * from the stored cursor.
 *
 * A `none` recurrence yields its single date and does NOT move the cursor:
 * there is nowhere to move it to. The daily cron never asks — both
 * materializers filter `recurrence <> 'none'` precisely because an item whose
 * cursor cannot advance would sit at the head of their oldest-first batch
 * forever — but the function stays total so it cannot surprise a caller that
 * does.
 */
export function occurrencesDue(
  item: RecurringItem,
  today: string,
  maxOccurrences: number = MAX_CATCH_UP_OCCURRENCES,
): DueOccurrences {
  if (item.nextDueOn > today) {
    return { occurrences: [], nextDueOn: item.nextDueOn, truncated: false };
  }

  if (item.recurrence === "none") {
    return {
      occurrences: [item.nextDueOn],
      nextDueOn: item.nextDueOn,
      truncated: false,
    };
  }

  const occurrences: string[] = [];
  let cursor = item.nextDueOn;

  while (cursor <= today && occurrences.length < maxOccurrences) {
    occurrences.push(cursor);
    const next = stepRecurrence(cursor, item.recurrence);
    // `next` is only null for 'none', handled above; the equality check is
    // paranoia against a step that fails to advance turning into a hot loop.
    if (next === null || next <= cursor) break;
    cursor = next;
  }

  return { occurrences, nextDueOn: cursor, truncated: cursor <= today };
}

// ---------------------------------------------------------------------------
// Rent projection — the TypeScript twin of public.rent_due_dates (0008)
// ---------------------------------------------------------------------------

export interface LeaseTerm {
  startDate: string;
  endDate: string;
  /** `leases.rent_due_day`, 1–31. */
  rentDueDay: number;
}

/**
 * Every rent due date for one lease inside `[from, to]`, oldest first.
 *
 * Same two rules as the SQL function of the same name, and they must stay the
 * same rules — the calendar reads the view, the cron reads this, and a
 * disagreement would mean a reminder about a date the calendar does not show:
 *
 *   1. the day is clamped to the length of its month, so a `rentDueDay` of 31
 *      is 28 February (29 in a leap year) rather than nothing at all;
 *   2. the series is clipped to the lease's own term.
 *
 * Returns [] rather than throwing on a nonsensical term (end before start, an
 * out-of-range day): the cron must survive one bad row.
 */
export function rentDueDates(
  lease: LeaseTerm,
  from: string,
  to: string,
): string[] {
  if (!Number.isInteger(lease.rentDueDay) || lease.rentDueDay < 1) return [];

  const windowStart = lease.startDate > from ? lease.startDate : from;
  const windowEnd = lease.endDate < to ? lease.endDate : to;
  if (windowStart > windowEnd) return [];

  const startYear = Number(windowStart.slice(0, 4));
  const startMonth = Number(windowStart.slice(5, 7));
  const endYear = Number(windowEnd.slice(0, 4));
  const endMonth = Number(windowEnd.slice(5, 7));

  const dates: string[] = [];
  for (
    let months = startYear * 12 + (startMonth - 1);
    months <= endYear * 12 + (endMonth - 1);
    months += 1
  ) {
    const year = Math.floor(months / 12);
    const month = (months % 12) + 1;
    const day = Math.min(lease.rentDueDay, daysInMonth(year, month));
    const due = `${year.toString().padStart(4, "0")}-${month
      .toString()
      .padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
    if (due >= windowStart && due <= windowEnd) dates.push(due);
  }
  return dates;
}

/**
 * How far ahead rent is announced. The spec's example reminder is "Rent due
 * tomorrow" (spec.md §US5), so the window has to include tomorrow; three days
 * gives someone a weekend's notice without nagging.
 */
export const RENT_LEAD_DAYS = 3;

/**
 * The rent date this lease should be reminded about today, or null.
 *
 * Deliberately returns the date rather than a boolean: it becomes part of the
 * notification's dedupe key, so the reminder fires on the first day the date
 * enters the window and never again for that month — the alternative, keying
 * on "today", would announce the same rent three mornings running.
 */
export function rentReminderDate(
  lease: LeaseTerm,
  today: string,
  leadDays: number = RENT_LEAD_DAYS,
): string | null {
  const upcoming = rentDueDates(lease, today, addDays(today, leadDays));
  return upcoming[0] ?? null;
}

// ---------------------------------------------------------------------------
// Deadline milestones
// ---------------------------------------------------------------------------

/**
 * The renewal conversation happens three times (FR: "Lease ends in 60 days —
 * start the renewal conversation"). Exact-day matching is what makes each one
 * fire once: the cron runs daily, so a term crosses 90, 60 and 30 days out on
 * exactly one morning each.
 */
export const LEASE_RENEWAL_MILESTONES = [90, 60, 30] as const;

export type LeaseRenewalMilestone = (typeof LEASE_RENEWAL_MILESTONES)[number];

/** Which renewal milestone this lease hits today, if any. */
export function leaseRenewalMilestone(
  today: string,
  endDate: string,
): LeaseRenewalMilestone | null {
  const days = daysBetween(today, endDate);
  return LEASE_RENEWAL_MILESTONES.find((m) => m === days) ?? null;
}

/** A warranty is worth mentioning two months before it lapses. */
export const WARRANTY_LEAD_DAYS = 60;

/**
 * The day an appliance reaches the end of its expected life
 * (`purchase_date + expected_lifespan_years`), or null when the record does
 * not say enough to know. Years are added as months so the clamping rule is
 * the same one every other date in the app uses — a 29 February purchase with
 * a 5-year life ends on 28 February.
 */
export function applianceLifespanEndsOn(
  purchaseDate: string | null,
  lifespanYears: number | null,
): string | null {
  if (!purchaseDate || !lifespanYears || lifespanYears <= 0) return null;
  try {
    return addMonthsClamped(purchaseDate, Math.round(lifespanYears) * 12);
  } catch {
    // A malformed purchase_date is one bad row, not a failed cron run.
    return null;
  }
}
