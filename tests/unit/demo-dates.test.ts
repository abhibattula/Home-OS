/**
 * The seeder's relative-date arithmetic (T077).
 *
 * The demo world's whole promise is that it looks alive whenever it was last
 * seeded, and that promise lives entirely in supabase/seed/demo-dates.ts. These
 * assertions are made against an injected clock rather than the real one, so
 * they say the same thing on a leap day, on the 31st, and in a year's time.
 */
import { describe, expect, it } from "vitest";

import {
  daysAgo,
  daysFromNow,
  demoClock,
  endOfMonth,
  hoursAgo,
  ledgerDate,
  minutesAgo,
  monthsAgo,
  monthsFromNow,
  monthStarts,
  onDayOfMonth,
  startOfMonth,
  termEndingInDays,
  termStartedMonthsAgo,
  timestampDaysAgo,
  timestampOn,
  yearsAgo,
} from "@/supabase/seed/demo-dates";
import { daysBetween } from "@/lib/utils/dates";

/** A Wednesday in the middle of a month, mid-afternoon UTC. */
const AT = new Date("2026-08-19T14:30:00.000Z");
const clock = demoClock(AT);

describe("demoClock", () => {
  it("anchors today, the instant, and the epoch to the same moment", () => {
    expect(clock.today).toBe("2026-08-19");
    expect(clock.now).toBe("2026-08-19T14:30:00.000Z");
    expect(clock.nowMs).toBe(AT.getTime());
  });

  it("defaults to the real clock", () => {
    const live = demoClock();
    expect(live.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(live.today).toBe(live.now.slice(0, 10));
  });
});

describe("date offsets", () => {
  it("moves forwards and backwards by days", () => {
    expect(daysFromNow(clock, 45)).toBe("2026-10-03");
    expect(daysAgo(clock, 19)).toBe("2026-07-31");
    expect(daysFromNow(clock, 0)).toBe(clock.today);
  });

  it("moves by calendar months, not by 30 days", () => {
    expect(monthsFromNow(clock, 4)).toBe("2026-12-19");
    expect(monthsAgo(clock, 8)).toBe("2025-12-19");
    expect(yearsAgo(clock, 22)).toBe("2004-08-19");
  });

  it("clamps a month step to the end of a short month", () => {
    const endOfJanuary = demoClock(new Date("2027-01-31T00:00:00.000Z"));
    expect(monthsFromNow(endOfJanuary, 1)).toBe("2027-02-28");
    const leapYear = demoClock(new Date("2028-01-31T00:00:00.000Z"));
    expect(monthsFromNow(leapYear, 1)).toBe("2028-02-29");
  });
});

describe("month boundaries", () => {
  it("finds the first and last day of a month", () => {
    expect(startOfMonth("2026-08-19")).toBe("2026-08-01");
    expect(endOfMonth("2026-08-19")).toBe("2026-08-31");
    expect(endOfMonth("2026-02-07")).toBe("2026-02-28");
    expect(endOfMonth("2028-02-07")).toBe("2028-02-29");
  });

  it("rejects a malformed date rather than slicing it", () => {
    expect(() => startOfMonth("2026-13-01")).toThrow();
    expect(() => endOfMonth("not-a-date")).toThrow();
  });

  it("clamps a day-of-month to the month it lands in", () => {
    expect(onDayOfMonth("2026-08-19", 5)).toBe("2026-08-05");
    // The rule that keeps a "due on the 31st" charge from vanishing.
    expect(onDayOfMonth("2026-02-10", 31)).toBe("2026-02-28");
    expect(onDayOfMonth("2028-02-10", 31)).toBe("2028-02-29");
    expect(onDayOfMonth("2026-08-19", 0)).toBe("2026-08-01");
  });
});

describe("ledgerDate", () => {
  it("keeps a past month's day exactly where it falls", () => {
    expect(ledgerDate(clock, "2026-05-01", 14)).toBe("2026-05-14");
    expect(ledgerDate(clock, "2026-02-01", 31)).toBe("2026-02-28");
  });

  it("never dates a transaction in the future", () => {
    // The bug this exists to prevent: seeding on the 2nd and booking the water
    // bill on the 9th, which the month-to-date report (1st → today) then
    // filters straight back out, leaving it empty.
    const earlyInTheMonth = demoClock(new Date("2026-08-02T06:00:00.000Z"));
    expect(ledgerDate(earlyInTheMonth, "2026-08-01", 14)).toBe("2026-08-02");
    expect(ledgerDate(earlyInTheMonth, "2026-08-01", 1)).toBe("2026-08-01");
    expect(ledgerDate(earlyInTheMonth, "2026-07-01", 28)).toBe("2026-07-28");
  });
});

describe("monthStarts", () => {
  const months = monthStarts(clock, 12);

  it("returns a year of month starts, oldest first", () => {
    expect(months).toHaveLength(12);
    expect(months[0]).toBe("2025-09-01");
    expect(months[11]).toBe("2026-08-01");
  });

  it("ends with the CURRENT month", () => {
    // Not a detail: the expense report screen defaults to month-to-date, so a
    // ledger that stopped last month would render an empty report on a freshly
    // seeded world.
    expect(months[months.length - 1]).toBe(startOfMonth(clock.today));
  });

  it("is strictly ascending, one month apart, with no repeats", () => {
    for (let index = 1; index < months.length; index += 1) {
      expect(months[index] > months[index - 1]).toBe(true);
      expect(months[index]).toBe(
        monthsFromNow(demoClock(new Date(`${months[index - 1]}T00:00:00Z`)), 1),
      );
    }
    expect(new Set(months).size).toBe(months.length);
  });
});

describe("timestamps", () => {
  it("counts back from the clock's instant", () => {
    expect(minutesAgo(clock, 30)).toBe("2026-08-19T14:00:00.000Z");
    expect(hoursAgo(clock, 2)).toBe("2026-08-19T12:30:00.000Z");
    expect(timestampDaysAgo(clock, 3)).toBe("2026-08-16T14:30:00.000Z");
  });

  it("places a message at a plausible hour of a past day", () => {
    expect(timestampOn(clock, 3, 9, 12)).toBe("2026-08-16T09:12:00.000Z");
    expect(timestampOn(clock, 0, 8)).toBe("2026-08-19T08:00:00.000Z");
  });

  it("orders a conversation the way it was written", () => {
    const conversation = [
      timestampOn(clock, 3, 9, 12),
      timestampOn(clock, 3, 10, 2),
      timestampOn(clock, 2, 8, 41),
      timestampOn(clock, 1, 17, 20),
    ];
    const sorted = [...conversation].sort();
    expect(sorted).toEqual(conversation);
  });
});

describe("lease terms", () => {
  it("ends exactly N days out and runs the full term", () => {
    const term = termEndingInDays(clock, 45, 12);
    expect(term.endDate).toBe(daysFromNow(clock, 45));
    expect(daysBetween(clock.today, term.endDate)).toBe(45);
    // A twelve-month term ending on the 3rd began on the 4th a year earlier.
    expect(term.startDate).toBe("2025-10-04");
    expect(term.startDate < term.endDate).toBe(true);
  });

  it("starts on the first of a past month and ends the day before its anniversary", () => {
    const term = termStartedMonthsAgo(clock, 8, 12);
    expect(term.startDate).toBe("2025-12-01");
    expect(term.endDate).toBe("2026-11-30");
    expect(term.startDate).toBe(startOfMonth(term.startDate));
  });

  it("produces a term that is still running when it should be", () => {
    const active = termStartedMonthsAgo(clock, 8, 12);
    expect(active.startDate <= clock.today).toBe(true);
    expect(active.endDate >= clock.today).toBe(true);

    // The prior tenancy on the same unit must be over before the current one
    // starts, or the no-overlapping-active-leases constraint would have an
    // opinion about the seed.
    const prior = termStartedMonthsAgo(clock, 22, 12);
    expect(prior.endDate < active.startDate).toBe(true);
  });
});
