/**
 * Recurrence date maths (T039) for lib/utils/dates.ts.
 *
 * `stepRecurrence` is what the daily materializer (T059) will use to roll a
 * maintenance schedule or a recurring expense forward, so month-end clamping
 * is not a curiosity: a boiler service booked on the 31st has to keep landing
 * at the end of the month, in a leap year as well as an ordinary one, without
 * ever skidding into the following month.
 */
import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonthsClamped,
  daysBetween,
  daysInMonth,
  parseIsoDate,
  stepRecurrence,
  todayIso,
  toIsoDate,
} from "@/lib/utils/dates";

describe("stepRecurrence", () => {
  it("returns null for a one-off — the caller decides what that means", () => {
    expect(stepRecurrence("2026-03-15", "none")).toBeNull();
  });

  it("steps weekly by seven days, across a month boundary", () => {
    expect(stepRecurrence("2026-03-15", "weekly")).toBe("2026-03-22");
    expect(stepRecurrence("2026-03-29", "weekly")).toBe("2026-04-05");
  });

  it("steps monthly, quarterly and yearly", () => {
    expect(stepRecurrence("2026-03-15", "monthly")).toBe("2026-04-15");
    expect(stepRecurrence("2026-03-15", "quarterly")).toBe("2026-06-15");
    expect(stepRecurrence("2026-03-15", "yearly")).toBe("2027-03-15");
  });

  it("clamps a month step to the end of a shorter month", () => {
    expect(stepRecurrence("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(stepRecurrence("2026-03-31", "monthly")).toBe("2026-04-30");
    expect(stepRecurrence("2026-05-31", "monthly")).toBe("2026-06-30");
  });

  it("clamps to 29 February in a leap year", () => {
    expect(stepRecurrence("2024-01-31", "monthly")).toBe("2024-02-29");
    expect(stepRecurrence("2023-11-29", "quarterly")).toBe("2024-02-29");
  });

  it("clamps 29 February to 28 when the next year is not a leap year", () => {
    expect(stepRecurrence("2024-02-29", "yearly")).toBe("2025-02-28");
  });

  it("clamps quarterly steps too (31 Aug → 30 Nov)", () => {
    expect(stepRecurrence("2026-08-31", "quarterly")).toBe("2026-11-30");
  });

  it("does not drift when stepped repeatedly from a month end", () => {
    // Clamping is lossy on purpose: once a schedule lands on the 28th it stays
    // there. Stepping is therefore always applied to the stored date, never
    // recomputed from the original — this test documents that behaviour.
    let date = "2026-01-31";
    const seen: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      date = stepRecurrence(date, "monthly")!;
      seen.push(date);
    }
    expect(seen).toEqual([
      "2026-02-28",
      "2026-03-28",
      "2026-04-28",
      "2026-05-28",
    ]);
  });

  it("crosses the year boundary", () => {
    expect(stepRecurrence("2026-12-15", "monthly")).toBe("2027-01-15");
    expect(stepRecurrence("2026-12-31", "monthly")).toBe("2027-01-31");
  });
});

describe("addMonthsClamped", () => {
  it("steps backwards as well as forwards", () => {
    expect(addMonthsClamped("2026-03-15", -1)).toBe("2026-02-15");
    expect(addMonthsClamped("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonthsClamped("2026-01-15", -1)).toBe("2025-12-15");
    expect(addMonthsClamped("2026-01-31", -13)).toBe("2024-12-31");
  });

  it("is a no-op for zero", () => {
    expect(addMonthsClamped("2026-02-28", 0)).toBe("2026-02-28");
  });
});

describe("date primitives", () => {
  it("counts days in a month, leap year included", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it("adds and subtracts whole days across boundaries", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("measures the gap between two dates, signed", () => {
    expect(daysBetween("2026-03-01", "2026-03-31")).toBe(30);
    expect(daysBetween("2026-03-31", "2026-03-01")).toBe(-30);
    expect(daysBetween("2026-03-01", "2026-03-01")).toBe(0);
    // A DST changeover must not cost or gain a day: everything is UTC.
    expect(daysBetween("2026-03-01", "2026-04-01")).toBe(31);
  });

  it("rejects a date that does not exist", () => {
    expect(() => parseIsoDate("2026-02-31")).toThrow();
    expect(() => parseIsoDate("2026-13-01")).toThrow();
    expect(() => parseIsoDate("07/08/2026")).toThrow();
  });

  it("round-trips through Date in UTC", () => {
    expect(toIsoDate(parseIsoDate("2026-08-07"))).toBe("2026-08-07");
    expect(todayIso(new Date(Date.UTC(2026, 7, 7, 23, 59)))).toBe("2026-08-07");
  });
});
