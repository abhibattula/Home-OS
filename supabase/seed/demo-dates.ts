/**
 * Relative-date arithmetic for the demo seeder (T074).
 *
 * THE RULE THIS FILE EXISTS TO ENFORCE: nothing in the demo world carries a
 * literal date. Every lease term, every expense, every message timestamp is
 * computed from the instant the seeder runs, so the calendar is alive on the
 * day somebody clicks "Try the live demo" — whether that is tonight or in two
 * years. A seeded world with hard-coded 2026 dates would look abandoned by the
 * time it mattered most.
 *
 * It is pure and clock-injectable precisely so tests/unit/demo-dates.test.ts
 * can make statements about it without a database or a real calendar, and it
 * reuses lib/utils/dates.ts rather than re-deriving month-end clamping: a
 * seeded rent date that disagreed with the app's own projection would put rows
 * on the ledger that the calendar never shows.
 */
import {
  addDays,
  addMonthsClamped,
  daysInMonth,
  parseIsoDate,
  toIsoDate,
  todayIso,
} from "@/lib/utils/dates";

/** The single instant a seed run is anchored to. */
export interface DemoClock {
  /** Today as `YYYY-MM-DD` (UTC), the base for every ISO **date**. */
  readonly today: string;
  /** The same instant as an ISO **timestamp**, for `created_at` columns. */
  readonly now: string;
  /** Epoch milliseconds — the base for every timestamp helper below. */
  readonly nowMs: number;
}

export function demoClock(now: Date = new Date()): DemoClock {
  return {
    today: todayIso(now),
    now: now.toISOString(),
    nowMs: now.getTime(),
  };
}

// ---------------------------------------------------------------------------
// Dates (`YYYY-MM-DD`)
// ---------------------------------------------------------------------------

/** `days` after today; negative goes backwards. */
export function daysFromNow(clock: DemoClock, days: number): string {
  return addDays(clock.today, days);
}

export function daysAgo(clock: DemoClock, days: number): string {
  return addDays(clock.today, -days);
}

/** Calendar months after today, end-of-month clamped (31 Jan + 1 = 28 Feb). */
export function monthsFromNow(clock: DemoClock, months: number): string {
  return addMonthsClamped(clock.today, months);
}

export function monthsAgo(clock: DemoClock, months: number): string {
  return addMonthsClamped(clock.today, -months);
}

export function yearsAgo(clock: DemoClock, years: number): string {
  return addMonthsClamped(clock.today, -Math.round(years * 12));
}

/** The first of the month the given date falls in. */
export function startOfMonth(iso: string): string {
  // parseIsoDate rejects a malformed value rather than silently slicing one.
  parseIsoDate(iso);
  return `${iso.slice(0, 7)}-01`;
}

/** The last day of the month the given date falls in. */
export function endOfMonth(iso: string): string {
  const date = parseIsoDate(iso);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  return `${iso.slice(0, 7)}-${daysInMonth(year, month).toString().padStart(2, "0")}`;
}

/**
 * The same month, on the given day — clamped to that month's length, so a
 * "due on the 31st" charge lands on 28 February rather than vanishing.
 */
export function onDayOfMonth(iso: string, day: number): string {
  const date = parseIsoDate(iso);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const clamped = Math.min(Math.max(day, 1), daysInMonth(year, month));
  return `${iso.slice(0, 7)}-${clamped.toString().padStart(2, "0")}`;
}

/**
 * A day inside a ledger month, never in the future.
 *
 * `monthStarts()` includes the current month, so "the water bill lands on the
 * 9th" would date a transaction a week ahead when the seeder runs on the 2nd.
 * That is not merely odd-looking: the expense report's default range is the 1st
 * to *today*, so a future-dated row is filtered straight back out and the
 * report reads empty for the first half of every month — the exact failure
 * seeding the current month was meant to prevent.
 */
export function ledgerDate(
  clock: DemoClock,
  monthStart: string,
  day: number,
): string {
  const candidate = onDayOfMonth(monthStart, day);
  return candidate > clock.today ? clock.today : candidate;
}

/**
 * The first of each of the last `count` months, oldest first, ending with the
 * current month. `monthStarts(clock, 12)` is "a year of ledger months,
 * including this one" — and including this one is what keeps the month-to-date
 * expense report from being empty on a freshly seeded world.
 */
export function monthStarts(clock: DemoClock, count: number): string[] {
  const months: string[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    months.push(startOfMonth(monthsAgo(clock, back)));
  }
  return months;
}

// ---------------------------------------------------------------------------
// Timestamps (ISO 8601 with a time) — `created_at`, `last_read_at`
// ---------------------------------------------------------------------------

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function minutesAgo(clock: DemoClock, minutes: number): string {
  return new Date(clock.nowMs - minutes * MINUTE_MS).toISOString();
}

export function hoursAgo(clock: DemoClock, hours: number): string {
  return new Date(clock.nowMs - hours * HOUR_MS).toISOString();
}

export function timestampDaysAgo(clock: DemoClock, days: number): string {
  return new Date(clock.nowMs - days * DAY_MS).toISOString();
}

/**
 * A timestamp inside a past day, at a plausible hour. Chat history that all
 * happened at 03:14 UTC reads as machine output; this spreads a conversation
 * across a working day without needing a random number generator (a seed run
 * that is not reproducible is a seed run nobody can debug).
 */
export function timestampOn(
  clock: DemoClock,
  daysBack: number,
  hourOfDay: number,
  minuteOfHour = 0,
): string {
  const day = new Date(clock.nowMs - daysBack * DAY_MS);
  day.setUTCHours(hourOfDay, minuteOfHour, 0, 0);
  return day.toISOString();
}

// ---------------------------------------------------------------------------
// Lease terms
// ---------------------------------------------------------------------------

export interface DemoTerm {
  readonly startDate: string;
  readonly endDate: string;
}

/**
 * A term of `months` that ends `days` from today — how the seeder puts a lease
 * exactly 45 days from its renewal conversation without naming a year.
 */
export function termEndingInDays(
  clock: DemoClock,
  days: number,
  months = 12,
): DemoTerm {
  const endDate = daysFromNow(clock, days);
  // A 12-month term ending on the 20th began on the 21st a year earlier.
  const startDate = addDays(addMonthsClamped(endDate, -months), 1);
  return { startDate, endDate };
}

/**
 * A term of `months` that began on the first of the month `monthsBack` months
 * ago — the shape of a tenancy someone is part-way through.
 */
export function termStartedMonthsAgo(
  clock: DemoClock,
  monthsBack: number,
  months = 12,
): DemoTerm {
  const startDate = startOfMonth(monthsAgo(clock, monthsBack));
  const endDate = addDays(addMonthsClamped(startDate, months), -1);
  return { startDate, endDate };
}

/** Re-exported so the world builder needs only this module for dates. */
export { addDays, addMonthsClamped, toIsoDate };
