/**
 * Calendar shaping (T060) — lib/utils/calendar.ts.
 *
 * The grid and the link rule are the two places a calendar quietly goes wrong:
 * a month that starts on the wrong weekday looks fine until February, and an
 * event that links to the wrong record is only noticed by whoever clicks it.
 * Both are pure functions here, so both can be stated rather than eyeballed.
 */
import { describe, expect, it } from "vitest";

import {
  agendaDays,
  buildMonthGrid,
  calendarEventHref,
  CALENDAR_KINDS,
  CALENDAR_KIND_COLORS,
  CALENDAR_KIND_LABELS,
  groupByDate,
  isCalendarKind,
  isMonth,
  monthOf,
  shiftMonth,
  sourceKey,
} from "@/lib/utils/calendar";

describe("month arithmetic", () => {
  it("wraps a year backwards and forwards", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-08", 0)).toBe("2026-08");
  });

  it("takes the month off an ISO date", () => {
    expect(monthOf("2026-08-07")).toBe("2026-08");
  });

  it("recognises a real month and rejects everything else", () => {
    expect(isMonth("2026-08")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-00")).toBe(false);
    expect(isMonth("2026-8")).toBe(false);
    expect(isMonth("not-a-month")).toBe(false);
    expect(isMonth(null)).toBe(false);
  });
});

describe("buildMonthGrid", () => {
  it("always begins on a Sunday and ends on a Saturday", () => {
    for (const month of ["2026-01", "2026-02", "2026-08", "2026-11"]) {
      const grid = buildMonthGrid(month);
      expect(new Date(`${grid.from}T00:00:00Z`).getUTCDay()).toBe(0);
      expect(new Date(`${grid.to}T00:00:00Z`).getUTCDay()).toBe(6);
    }
  });

  it("emits whole weeks and nothing but whole weeks", () => {
    const grid = buildMonthGrid("2026-08");
    expect(grid.weeks.every((week) => week.length === 7)).toBe(true);
    expect(grid.weeks.flat()).toHaveLength(grid.weeks.length * 7);
  });

  it("covers every day of the month exactly once", () => {
    const grid = buildMonthGrid("2026-08");
    const inMonth = grid.weeks
      .flat()
      .filter((day) => day.inMonth)
      .map((day) => day.date);
    expect(inMonth).toHaveLength(31);
    expect(inMonth[0]).toBe("2026-08-01");
    expect(inMonth[30]).toBe("2026-08-31");
    expect(new Set(inMonth).size).toBe(31);
  });

  it("pads with real neighbouring dates, not blanks", () => {
    // 1 August 2026 is a Saturday, so the first row borrows six days of July.
    const grid = buildMonthGrid("2026-08");
    const firstWeek = grid.weeks[0];
    expect(firstWeek[0].date).toBe("2026-07-26");
    expect(firstWeek[0].inMonth).toBe(false);
    expect(firstWeek[6].date).toBe("2026-08-01");
    expect(firstWeek[6].inMonth).toBe(true);
  });

  it("uses no more weeks than the month needs", () => {
    // February 2027 has 28 days and begins on a Monday: five rows, not six.
    expect(buildMonthGrid("2027-02").weeks).toHaveLength(5);
    // February 2026 has 28 days and begins on a Sunday: exactly four.
    expect(buildMonthGrid("2026-02").weeks).toHaveLength(4);
  });

  it("handles a leap February", () => {
    const grid = buildMonthGrid("2028-02");
    const inMonth = grid.weeks.flat().filter((day) => day.inMonth);
    expect(inMonth).toHaveLength(29);
    expect(inMonth[28].date).toBe("2028-02-29");
  });

  it("carries its own neighbours and a human label", () => {
    const grid = buildMonthGrid("2026-01");
    expect(grid.previousMonth).toBe("2025-12");
    expect(grid.nextMonth).toBe("2026-02");
    expect(grid.label).toBe("January 2026");
  });

  it("falls back rather than throwing on a nonsense month", () => {
    const grid = buildMonthGrid("banana");
    expect(isMonth(grid.month)).toBe(true);
    expect(grid.weeks.length).toBeGreaterThan(0);
  });
});

describe("kinds", () => {
  it("accepts exactly the vocabulary the view emits", () => {
    for (const kind of CALENDAR_KINDS) expect(isCalendarKind(kind)).toBe(true);
    expect(isCalendarKind("birthday")).toBe(false);
    expect(isCalendarKind(null)).toBe(false);
  });

  it("gives every kind a label and a distinct colour", () => {
    const colors = CALENDAR_KINDS.map((kind) => CALENDAR_KIND_COLORS[kind]);
    expect(new Set(colors).size).toBe(CALENDAR_KINDS.length);
    for (const kind of CALENDAR_KINDS) {
      expect(CALENDAR_KIND_LABELS[kind]).toBeTruthy();
    }
  });
});

describe("calendarEventHref", () => {
  const property = "11111111-1111-4111-8111-111111111111";
  const source = "22222222-2222-4222-8222-222222222222";
  const appliance = "33333333-3333-4333-8333-333333333333";

  it("sends rent and lease-end events to the lease itself", () => {
    for (const kind of ["rent", "lease_end"] as const) {
      expect(
        calendarEventHref({
          source: "lease",
          sourceId: source,
          propertyId: property,
          kind,
        }),
      ).toBe(`/properties/${property}/leases/${source}`);
    }
  });

  it("sends a warranty to the appliance that carries it", () => {
    expect(
      calendarEventHref(
        {
          source: "warranty",
          sourceId: source,
          propertyId: property,
          kind: "warranty",
        },
        { [sourceKey("warranty", source)]: appliance },
      ),
    ).toBe(`/properties/${property}/appliances/${appliance}`);
  });

  it("sends a schedule to its appliance, and to the list when there is none", () => {
    expect(
      calendarEventHref(
        {
          source: "schedule",
          sourceId: source,
          propertyId: property,
          kind: "maintenance",
        },
        { [sourceKey("schedule", source)]: appliance },
      ),
    ).toBe(`/properties/${property}/appliances/${appliance}`);

    expect(
      calendarEventHref({
        source: "schedule",
        sourceId: source,
        propertyId: property,
        kind: "maintenance",
      }),
    ).toBe(`/properties/${property}/appliances`);
  });

  it("never confuses a warranty id with a schedule id", () => {
    // Same id, two relations: the key namespaces them, so a warranty must not
    // pick up the schedule's appliance.
    const links = { [sourceKey("schedule", source)]: appliance };
    expect(
      calendarEventHref(
        {
          source: "warranty",
          sourceId: source,
          propertyId: property,
          kind: "warranty",
        },
        links,
      ),
    ).toBe(`/properties/${property}/appliances`);
  });

  it("sends a task to the tasks page, property or not", () => {
    expect(
      calendarEventHref({
        source: "task",
        sourceId: source,
        propertyId: null,
        kind: "task",
      }),
    ).toBe("/tasks");
  });

  it("falls back to the property, then to the calendar", () => {
    expect(
      calendarEventHref({
        source: "something_new",
        sourceId: source,
        propertyId: property,
        kind: "task",
      }),
    ).toBe(`/properties/${property}`);

    expect(
      calendarEventHref({
        source: "lease",
        sourceId: source,
        propertyId: null,
        kind: "rent",
      }),
    ).toBe("/calendar");
  });
});

describe("grouping", () => {
  const events = [
    { date: "2026-08-10", title: "b" },
    { date: "2026-08-01", title: "a" },
    { date: "2026-08-10", title: "c" },
  ];

  it("keys events by date, preserving the order given", () => {
    const byDate = groupByDate(events);
    expect([...byDate.keys()]).toEqual(["2026-08-10", "2026-08-01"]);
    expect(byDate.get("2026-08-10")?.map((event) => event.title)).toEqual([
      "b",
      "c",
    ]);
    expect(byDate.get("2026-08-02")).toBeUndefined();
  });

  it("orders the agenda oldest first and drops empty days", () => {
    const days = agendaDays(events);
    expect(days.map((day) => day.date)).toEqual(["2026-08-01", "2026-08-10"]);
    expect(days[1].events).toHaveLength(2);
  });

  it("has nothing to say about no events", () => {
    expect(agendaDays([])).toEqual([]);
  });
});
