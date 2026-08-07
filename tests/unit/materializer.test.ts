/**
 * The daily engine's scheduling rules (T065) — lib/utils/schedule.ts.
 *
 * These are the guarantees app/api/cron/daily/route.ts is built on, stated
 * about functions rather than about a cron run nobody can reproduce:
 *
 *   * a machine that was asleep owes every occurrence it missed, once each;
 *   * month-end arithmetic clamps rather than skidding into the next month;
 *   * running the same day twice produces the same dates, so the database's
 *     unique indexes have something stable to refuse;
 *   * a rent day survives February;
 *   * the 90/60/30 renewal milestones each fire on exactly one morning.
 *
 * The rent projection here is deliberately a twin of `public.rent_due_dates`
 * in 0008_calendar_notify.sql — the calendar view reads the SQL, the reminder
 * pass reads this, and a disagreement between them would mean announcing a
 * date the calendar does not show. The cases below are chosen to pin the two
 * rules the SQL also implements: clamping, and clipping to the lease term.
 */
import { describe, expect, it } from "vitest";

import {
  applianceLifespanEndsOn,
  LEASE_RENEWAL_MILESTONES,
  leaseRenewalMilestone,
  MAX_CATCH_UP_OCCURRENCES,
  occurrencesDue,
  rentDueDates,
  rentReminderDate,
  RENT_LEAD_DAYS,
} from "@/lib/utils/schedule";

describe("occurrencesDue — catch-up", () => {
  it("produces nothing when the next date has not arrived", () => {
    const due = occurrencesDue(
      { nextDueOn: "2026-09-01", recurrence: "monthly" },
      "2026-08-07",
    );
    expect(due.occurrences).toEqual([]);
    expect(due.nextDueOn).toBe("2026-09-01");
    expect(due.truncated).toBe(false);
  });

  it("produces exactly one occurrence on the day it comes due", () => {
    const due = occurrencesDue(
      { nextDueOn: "2026-08-07", recurrence: "monthly" },
      "2026-08-07",
    );
    expect(due.occurrences).toEqual(["2026-08-07"]);
    expect(due.nextDueOn).toBe("2026-09-07");
  });

  it("a monthly schedule idle for three months yields exactly three occurrences", () => {
    // The machine was last awake in April; it is now the end of July. Three
    // dates have passed and each one is a separate job that was not done.
    const due = occurrencesDue(
      { nextDueOn: "2026-05-07", recurrence: "monthly" },
      "2026-07-31",
    );
    expect(due.occurrences).toEqual(["2026-05-07", "2026-06-07", "2026-07-07"]);
    expect(due.occurrences).toHaveLength(3);
    expect(due.nextDueOn).toBe("2026-08-07");
    expect(due.truncated).toBe(false);
  });

  it("catches up weekly and quarterly schedules on the same rule", () => {
    expect(
      occurrencesDue({ nextDueOn: "2026-07-06", recurrence: "weekly" }, "2026-08-02")
        .occurrences,
    ).toEqual(["2026-07-06", "2026-07-13", "2026-07-20", "2026-07-27"]);

    // The 2026-08-15 occurrence has not arrived yet on the 7th.
    expect(
      occurrencesDue(
        { nextDueOn: "2025-11-15", recurrence: "quarterly" },
        "2026-08-07",
      ).occurrences,
    ).toEqual(["2025-11-15", "2026-02-15", "2026-05-15"]);
  });

  it("clamps a month-end schedule instead of losing it (Jan 31 → Feb 28)", () => {
    const due = occurrencesDue(
      { nextDueOn: "2026-01-31", recurrence: "monthly" },
      "2026-03-15",
    );
    expect(due.occurrences).toEqual(["2026-01-31", "2026-02-28"]);
    expect(due.nextDueOn).toBe("2026-03-28");
  });

  it("clamps to 29 February in a leap year", () => {
    const due = occurrencesDue(
      { nextDueOn: "2024-01-31", recurrence: "monthly" },
      "2024-02-29",
    );
    expect(due.occurrences).toEqual(["2024-01-31", "2024-02-29"]);
    expect(due.nextDueOn).toBe("2024-03-29");
  });

  it("caps a very long absence and says so, leaving the rest due", () => {
    // Weekly, untouched for two years: 100+ dates. One night materializes the
    // cap; the cursor stops there, so tomorrow's run continues the catch-up.
    const due = occurrencesDue(
      { nextDueOn: "2024-08-07", recurrence: "weekly" },
      "2026-08-07",
    );
    expect(due.occurrences).toHaveLength(MAX_CATCH_UP_OCCURRENCES);
    expect(due.truncated).toBe(true);
    expect(due.nextDueOn <= "2026-08-07").toBe(true);
    expect(due.nextDueOn).toBe("2025-01-22");
  });

  it("a one-off item fires once and leaves its cursor alone", () => {
    // There is nowhere to advance a 'none' recurrence to, which is exactly why
    // both materializers filter it out of their oldest-first batch. The
    // function stays total anyway, so a future caller gets a defined answer
    // rather than an exception.
    const due = occurrencesDue(
      { nextDueOn: "2026-08-01", recurrence: "none" },
      "2026-08-07",
    );
    expect(due.occurrences).toEqual(["2026-08-01"]);
    expect(due.nextDueOn).toBe("2026-08-01");
  });
});

describe("occurrencesDue — running twice on the same day", () => {
  it("the second run of the day produces nothing new", () => {
    const schedule = { nextDueOn: "2026-05-07", recurrence: "monthly" as const };
    const today = "2026-08-07";

    const first = occurrencesDue(schedule, today);
    // The cron advances the stored cursor to first.nextDueOn, then runs again.
    const second = occurrencesDue(
      { nextDueOn: first.nextDueOn, recurrence: schedule.recurrence },
      today,
    );

    expect(first.occurrences).toEqual([
      "2026-05-07",
      "2026-06-07",
      "2026-07-07",
      "2026-08-07",
    ]);
    expect(second.occurrences).toEqual([]);
    expect(second.nextDueOn).toBe(first.nextDueOn);
  });

  it("a run that failed to advance the cursor repeats the SAME dates, never new ones", () => {
    // The insert landed but the cursor update did not — the crash the ordering
    // in the materializer is designed around. What the next run offers must be
    // byte-identical, so the unique index recognises it as a duplicate.
    const schedule = { nextDueOn: "2026-05-07", recurrence: "monthly" as const };
    const today = "2026-08-07";
    expect(occurrencesDue(schedule, today).occurrences).toEqual(
      occurrencesDue(schedule, today).occurrences,
    );
  });
});

describe("rentDueDates — the projection behind the calendar and the reminders", () => {
  const term = {
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    rentDueDay: 1,
  };

  it("lands on the same day each month across the window", () => {
    expect(rentDueDates(term, "2026-03-01", "2026-06-30")).toEqual([
      "2026-03-01",
      "2026-04-01",
      "2026-05-01",
      "2026-06-01",
    ]);
  });

  it("clamps a 31st due day to the length of every short month", () => {
    const monthEnd = {
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      rentDueDay: 31,
    };
    expect(rentDueDates(monthEnd, "2026-01-01", "2026-06-30")).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
      "2026-06-30",
    ]);
  });

  it("clamps to 29 February in a leap year", () => {
    const leap = {
      startDate: "2024-01-01",
      endDate: "2024-12-31",
      rentDueDay: 30,
    };
    expect(rentDueDates(leap, "2024-02-01", "2024-03-31")).toEqual([
      "2024-02-29",
      "2024-03-30",
    ]);
  });

  it("clips to the lease term — no rent before move-in or after the end", () => {
    const shortTerm = {
      startDate: "2026-03-15",
      endDate: "2026-06-10",
      rentDueDay: 1,
    };
    // March's 1st is before the term starts and July's is after it ends.
    expect(rentDueDates(shortTerm, "2026-01-01", "2026-12-31")).toEqual([
      "2026-04-01",
      "2026-05-01",
      "2026-06-01",
    ]);
  });

  it("returns nothing when the window and the term do not overlap", () => {
    expect(rentDueDates(term, "2027-01-01", "2027-12-31")).toEqual([]);
    expect(rentDueDates(term, "2025-01-01", "2025-12-31")).toEqual([]);
  });

  it("survives a nonsensical row rather than throwing", () => {
    expect(
      rentDueDates(
        { startDate: "2026-06-01", endDate: "2026-01-01", rentDueDay: 1 },
        "2026-01-01",
        "2026-12-31",
      ),
    ).toEqual([]);
    expect(rentDueDates({ ...term, rentDueDay: 0 }, "2026-01-01", "2026-12-31")).toEqual(
      [],
    );
  });
});

describe("rentReminderDate", () => {
  const term = {
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    rentDueDay: 5,
  };

  it("says nothing until the rent is inside the notice window", () => {
    expect(rentReminderDate(term, "2026-08-01")).toBeNull();
  });

  it("names the date the moment it enters the window, and keeps naming it", () => {
    // The date — not "today" — is what the notification is keyed on, so the
    // reminder is written once and the following mornings insert nothing.
    expect(rentReminderDate(term, "2026-08-02")).toBe("2026-08-05");
    expect(rentReminderDate(term, "2026-08-03")).toBe("2026-08-05");
    expect(rentReminderDate(term, "2026-08-05")).toBe("2026-08-05");
    expect(RENT_LEAD_DAYS).toBe(3);
  });

  it("clamps the reminder for a 31st due day in February", () => {
    const monthEnd = { ...term, rentDueDay: 31 };
    expect(rentReminderDate(monthEnd, "2026-02-26")).toBe("2026-02-28");
  });
});

describe("leaseRenewalMilestone", () => {
  it("fires on exactly one day for each of 90, 60 and 30", () => {
    const endDate = "2026-12-31";
    const hits: number[] = [];
    // Walk every morning of the last five months of the term.
    for (const day of daysBefore(endDate, 150)) {
      const milestone = leaseRenewalMilestone(day, endDate);
      if (milestone !== null) hits.push(milestone);
    }
    expect(hits).toEqual([90, 60, 30]);
  });

  it("matches the exact day, not a range", () => {
    expect(leaseRenewalMilestone("2026-10-02", "2026-12-31")).toBe(90);
    expect(leaseRenewalMilestone("2026-10-01", "2026-12-31")).toBeNull();
    expect(leaseRenewalMilestone("2026-10-03", "2026-12-31")).toBeNull();
    expect(LEASE_RENEWAL_MILESTONES).toEqual([90, 60, 30]);
  });

  it("says nothing about a term that has already ended", () => {
    expect(leaseRenewalMilestone("2027-01-15", "2026-12-31")).toBeNull();
  });
});

describe("applianceLifespanEndsOn", () => {
  it("adds the expected lifespan in whole years", () => {
    expect(applianceLifespanEndsOn("2014-06-01", 12)).toBe("2026-06-01");
  });

  it("clamps a 29 February purchase to 28 February", () => {
    expect(applianceLifespanEndsOn("2024-02-29", 5)).toBe("2029-02-28");
  });

  it("says nothing when the record does not say enough", () => {
    expect(applianceLifespanEndsOn(null, 10)).toBeNull();
    expect(applianceLifespanEndsOn("2014-06-01", null)).toBeNull();
    expect(applianceLifespanEndsOn("2014-06-01", 0)).toBeNull();
    expect(applianceLifespanEndsOn("not-a-date", 10)).toBeNull();
  });
});

/** The `count` mornings up to and including `endDate`, oldest first. */
function daysBefore(endDate: string, count: number): string[] {
  const end = new Date(`${endDate}T00:00:00Z`).getTime();
  return Array.from({ length: count }, (_, index) =>
    new Date(end - (count - index) * 86_400_000).toISOString().slice(0, 10),
  );
}
