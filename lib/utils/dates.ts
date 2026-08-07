/**
 * ISO date helpers (T015). All dates are `YYYY-MM-DD` strings handled in UTC
 * so results never depend on the server/browser timezone.
 *
 * stepRecurrence() is the recurrence-step primitive the daily cron
 * materializer (T059) will build on — month steps are end-of-month clamped
 * (Jan 31 + 1 month = Feb 28/29), matching how rent/schedule dates behave.
 */
import type { Enums } from "@/lib/db";

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse `YYYY-MM-DD` into a Date at UTC midnight; throws on invalid input. */
export function parseIsoDate(iso: string): Date {
  const match = ISO_DATE_PATTERN.exec(iso);
  if (!match) {
    throw new Error(`Invalid ISO date: "${iso}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Reject wrapped dates like 2026-02-31 (which Date would roll into March).
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Invalid ISO date: "${iso}"`);
  }
  return date;
}

/** Format a Date as `YYYY-MM-DD` using its UTC components. */
export function toIsoDate(date: Date): string {
  const year = date.getUTCFullYear().toString().padStart(4, "0");
  const month = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const day = date.getUTCDate().toString().padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Today as `YYYY-MM-DD` (UTC). */
export function todayIso(now: Date = new Date()): string {
  return toIsoDate(now);
}

/** Number of days in a (1-based) month of a year. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Add (or subtract) whole days. */
export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toIsoDate(date);
}

/**
 * Add calendar months with end-of-month clamping:
 *   addMonthsClamped("2026-01-31", 1) === "2026-02-28"
 *   addMonthsClamped("2024-01-31", 1) === "2024-02-29"
 *   addMonthsClamped("2026-03-15", -1) === "2026-02-15"
 */
export function addMonthsClamped(iso: string, months: number): string {
  const date = parseIsoDate(iso);
  const year = date.getUTCFullYear();
  const monthIndex = date.getUTCMonth();
  const day = date.getUTCDate();

  const targetMonths = year * 12 + monthIndex + months;
  const targetYear = Math.floor(targetMonths / 12);
  const targetMonthIndex = ((targetMonths % 12) + 12) % 12;
  const clampedDay = Math.min(
    day,
    daysInMonth(targetYear, targetMonthIndex + 1),
  );
  return toIsoDate(new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay)));
}

/** Whole days from `fromIso` to `toIso` (positive when toIso is later). */
export function daysBetween(fromIso: string, toIso: string): number {
  const ms = parseIsoDate(toIso).getTime() - parseIsoDate(fromIso).getTime();
  return Math.round(ms / 86_400_000);
}

/**
 * Advance a recurring date by one recurrence period (month steps clamped).
 * Returns null for 'none' — the caller decides what a non-recurring item does.
 */
export function stepRecurrence(
  iso: string,
  recurrence: Enums<"recurrence">,
): string | null {
  switch (recurrence) {
    case "none":
      return null;
    case "weekly":
      return addDays(iso, 7);
    case "monthly":
      return addMonthsClamped(iso, 1);
    case "quarterly":
      return addMonthsClamped(iso, 3);
    case "yearly":
      return addMonthsClamped(iso, 12);
  }
}
