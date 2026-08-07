/**
 * Calendar shaping (T060) — the month grid, the kind vocabulary, and the rule
 * that turns a `calendar_events` row back into the record it came from.
 *
 * All of it is pure and clock-free so tests/unit/calendar.test.ts can make
 * statements about functions rather than about a rendered page: "a month grid
 * always starts on a Sunday and always ends on a Saturday", "a warranty event
 * links to its appliance", "an unknown kind is dropped rather than rendered
 * uncoloured".
 *
 * Dates are `YYYY-MM-DD` throughout, months are `YYYY-MM`, and both compare
 * correctly as strings — which is why the arithmetic below is done on numbers
 * pulled out of the text rather than through Date, except where a real weekday
 * is needed.
 */
import { addDays, daysInMonth, parseIsoDate, toIsoDate } from "./dates";

// ---------------------------------------------------------------------------
// Kinds
// ---------------------------------------------------------------------------

/**
 * The `kind` vocabulary emitted by `public.calendar_events` (0008). Free text
 * in the view — as `notifications.type` is in its table — so this list is what
 * the UI is willing to render, and a row carrying anything else is dropped
 * rather than shown in a default colour that means nothing.
 */
export const CALENDAR_KINDS = [
  "rent",
  "lease_end",
  "warranty",
  "maintenance",
  "task",
] as const;

export type CalendarKind = (typeof CALENDAR_KINDS)[number];

export const CALENDAR_KIND_LABELS: Record<CalendarKind, string> = {
  rent: "Rent",
  lease_end: "Lease ends",
  warranty: "Warranty",
  maintenance: "Upkeep",
  task: "Task",
};

/**
 * Five series colours, and the same reasoning as
 * components/features/expenses/ExpenseCharts.tsx: the `--chart-*` variables are
 * grayscale until the design pass lands, and grayscale cannot tell five series
 * apart. So these are literal values drawn from the approved palette — cedar
 * and brass from the theme tokens (app/globals.css), the clay already validated
 * for the money charts, and two warm neutrals — rather than a new palette.
 *
 * They differ in lightness as well as hue (cedar 34%, clay 51%, brass 68%,
 * espresso 14%, stone 45% in OKLCH terms), which is what keeps them separable
 * under protanopia and deuteranopia, where hue alone would not be. Colour is
 * never the only channel anyway: every chip and every event carries its label.
 */
export const CALENDAR_KIND_COLORS: Record<CalendarKind, string> = {
  /** Cedar — the brand green; money arriving is the calendar's spine. */
  rent: "#2f5d50",
  /** Clay — a deadline, and the same hue the expense charts use for outflow. */
  lease_end: "#c2410c",
  /** Brass — the other brand token; cover running out is worth a warm flag. */
  warranty: "#c9a227",
  /** Espresso — upkeep is the fabric of the house, drawn in its darkest ink. */
  maintenance: "#221b14",
  /** Stone — a plain to-do, deliberately the quietest thing on the grid. */
  task: "#6b6455",
};

export function isCalendarKind(value: string | null): value is CalendarKind {
  return (
    value !== null && (CALENDAR_KINDS as readonly string[]).includes(value)
  );
}

// ---------------------------------------------------------------------------
// Months
// ---------------------------------------------------------------------------

/** `YYYY-MM` of an ISO date. */
export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

/** A `YYYY-MM` that is `delta` months away (negative goes back). */
export function shiftMonth(month: string, delta: number): string {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(index)) return month;

  const total = year * 12 + index + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12;
  return `${nextYear.toString().padStart(4, "0")}-${(nextMonth + 1)
    .toString()
    .padStart(2, "0")}`;
}

/** "2026-08" → "August 2026". UTC, so a month never slips a boundary. */
export function monthLabel(month: string, locale = "en-US"): string {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(index)) return month;
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, index, 1)));
}

/** True when `month` is a well-formed `YYYY-MM` naming a real month. */
export function isMonth(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return false;
  const index = Number(value.slice(5, 7));
  return index >= 1 && index <= 12;
}

export interface CalendarDay {
  /** `YYYY-MM-DD`. */
  date: string;
  /** False for the leading/trailing days borrowed from the adjacent months. */
  inMonth: boolean;
}

export interface CalendarMonthGrid {
  month: string;
  label: string;
  /** Whole weeks, Sunday first. Four to six of them, never a ragged row. */
  weeks: CalendarDay[][];
  /** The grid's own bounds — what the events query should ask for. */
  from: string;
  to: string;
  previousMonth: string;
  nextMonth: string;
}

/** Column headings for the grid, in the same order `buildMonthGrid` emits. */
export const WEEKDAY_LABELS = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

/**
 * The month as whole Sunday-to-Saturday weeks.
 *
 * The grid is padded out to real dates rather than to blanks, because the days
 * either side of a month boundary carry events people care about — the 1st of
 * next month is where rent lands — and a blank cell cannot hold one. They are
 * marked `inMonth: false` so the render can mute them.
 *
 * Exactly as many weeks as the month needs (four in a non-leap February that
 * starts on a Sunday, six for a 31-day month starting on a Friday), never a
 * fixed six: a trailing row of nothing but next month is noise.
 */
export function buildMonthGrid(month: string): CalendarMonthGrid {
  const safeMonth = isMonth(month) ? month : monthOf(toIsoDate(new Date()));
  const first = `${safeMonth}-01`;
  const year = Number(safeMonth.slice(0, 4));
  const index = Number(safeMonth.slice(5, 7));
  const last = `${safeMonth}-${daysInMonth(year, index)
    .toString()
    .padStart(2, "0")}`;

  const from = addDays(first, -parseIsoDate(first).getUTCDay());
  const to = addDays(last, 6 - parseIsoDate(last).getUTCDay());

  const weeks: CalendarDay[][] = [];
  let cursor = from;
  while (cursor <= to) {
    const week: CalendarDay[] = [];
    for (let day = 0; day < 7; day += 1) {
      week.push({ date: cursor, inMonth: monthOf(cursor) === safeMonth });
      cursor = addDays(cursor, 1);
    }
    weeks.push(week);
  }

  return {
    month: safeMonth,
    label: monthLabel(safeMonth),
    weeks,
    from,
    to,
    previousMonth: shiftMonth(safeMonth, -1),
    nextMonth: shiftMonth(safeMonth, 1),
  };
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** The subset of a calendar row this module reasons about. */
export interface CalendarEventLike {
  source: string;
  sourceId: string | null;
  propertyId: string | null;
  kind: CalendarKind;
}

/**
 * Key under which an appliance id is looked up for a warranty or a schedule.
 * Both are `source:source_id`, so the two id spaces cannot be confused.
 */
export function sourceKey(source: string, sourceId: string | null): string {
  return `${source}:${sourceId ?? ""}`;
}

/**
 * Where an event goes when it is clicked — the record it was derived from, not
 * a calendar detail page. The calendar is a lens over other people's data and
 * should always hand you back to the thing itself.
 *
 * Warranties and schedules are the awkward ones: `calendar_events` carries
 * their own id, but both of them live on an appliance's page. The caller
 * resolves that (one batched read, lib/db/calendar.ts) and passes it in here;
 * without it the link still works, it just lands on the appliance list.
 */
export function calendarEventHref(
  event: CalendarEventLike,
  applianceBySource: Record<string, string | null> = {},
): string {
  const property = event.propertyId;

  if (event.source === "task") return "/tasks";
  if (!property) return "/calendar";

  if (event.source === "lease") {
    return event.sourceId
      ? `/properties/${property}/leases/${event.sourceId}`
      : `/properties/${property}/leases`;
  }

  if (event.source === "warranty" || event.source === "schedule") {
    const applianceId = applianceBySource[sourceKey(event.source, event.sourceId)];
    return applianceId
      ? `/properties/${property}/appliances/${applianceId}`
      : `/properties/${property}/appliances`;
  }

  return `/properties/${property}`;
}

/**
 * Events by ISO date, in the order they were given. The grid renders cells for
 * dates that may have nothing on them, so this is a lookup rather than a
 * partition — a missing key is an empty day.
 */
export function groupByDate<T extends { date: string }>(
  events: T[],
): Map<string, T[]> {
  const byDate = new Map<string, T[]>();
  for (const event of events) {
    const bucket = byDate.get(event.date);
    if (bucket) bucket.push(event);
    else byDate.set(event.date, [event]);
  }
  return byDate;
}

/**
 * Dates that carry at least one event, oldest first — the agenda's spine.
 * Sorted here rather than relying on the query, because the view is a UNION of
 * five branches and only the outer order-by makes it stable.
 */
export function agendaDays<T extends { date: string }>(
  events: T[],
): Array<{ date: string; events: T[] }> {
  return [...groupByDate(events).entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, dayEvents]) => ({ date, events: dayEvents }));
}
