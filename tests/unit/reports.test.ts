/**
 * Money aggregation tests (T039) for lib/utils/reports.ts — the one place in
 * the app that adds money up, and therefore the one place worth pinning to
 * hand-computed figures.
 *
 * Every expectation below is arithmetic done by hand in integer cents. If a
 * refactor ever makes a total drift, the report, the CSV and (later) the
 * assistant all drift with it, which is exactly what these tests exist to
 * prevent.
 */
import { describe, expect, it } from "vitest";

import {
  bucketExpensesByMonth,
  categoryShare,
  expenseCsvRows,
  resolveReportRange,
  reportRangeQuery,
  summarizeExpenses,
  type ExpenseRowLike,
} from "@/lib/utils/reports";

function row(
  kind: "expense" | "income",
  category: string,
  amount_cents: number,
  incurred_on = "2026-03-04",
): ExpenseRowLike {
  return { kind, category, amount_cents, incurred_on };
}

describe("summarizeExpenses", () => {
  it("returns zeroes for no rows", () => {
    const summary = summarizeExpenses([]);
    expect(summary).toEqual({
      count: 0,
      income_cents: 0,
      expense_cents: 0,
      net_cents: 0,
      income_categories: [],
      expense_categories: [],
    });
  });

  it("totals a mixed ledger exactly (hand-computed)", () => {
    //   in: 185000 + 185000 + 4500        = 374500
    //  out:  24075 +  8999 + 12000 + 1    =  45075
    //  net: 374500 - 45075                = 329425
    const rows = [
      row("income", "Rent", 185_000, "2026-01-01"),
      row("income", "Rent", 185_000, "2026-02-01"),
      row("income", "Late fee", 4_500, "2026-02-06"),
      row("expense", "Repairs", 24_075, "2026-01-14"),
      row("expense", "Utilities", 8_999, "2026-01-31"),
      row("expense", "Repairs", 12_000, "2026-02-11"),
      row("expense", "Supplies", 1, "2026-02-11"),
    ];

    const summary = summarizeExpenses(rows);
    expect(summary.count).toBe(7);
    expect(summary.income_cents).toBe(374_500);
    expect(summary.expense_cents).toBe(45_075);
    expect(summary.net_cents).toBe(329_425);
  });

  it("keeps the sign in `kind`, never in the amount", () => {
    const summary = summarizeExpenses([
      row("expense", "Repairs", 10_000),
      row("income", "Rent", 10_000),
    ]);
    expect(summary.income_cents).toBe(10_000);
    expect(summary.expense_cents).toBe(10_000);
    expect(summary.net_cents).toBe(0);
  });

  it("reports a loss as a negative net", () => {
    const summary = summarizeExpenses([
      row("income", "Rent", 50_000),
      row("expense", "Roof", 1_250_000),
    ]);
    expect(summary.net_cents).toBe(-1_200_000);
  });

  it("groups by category within each direction and counts entries", () => {
    const summary = summarizeExpenses([
      row("expense", "Repairs", 24_075),
      row("expense", "Repairs", 12_000),
      row("expense", "Utilities", 8_999),
      row("income", "Rent", 185_000),
    ]);

    expect(summary.expense_categories).toEqual([
      { kind: "expense", category: "Repairs", total_cents: 36_075, count: 2 },
      { kind: "expense", category: "Utilities", total_cents: 8_999, count: 1 },
    ]);
    expect(summary.income_categories).toEqual([
      { kind: "income", category: "Rent", total_cents: 185_000, count: 1 },
    ]);
  });

  it("keeps identically named categories apart across directions", () => {
    // "Deposit" is money in when it arrives and money out when it is returned.
    const summary = summarizeExpenses([
      row("income", "Deposit", 200_000),
      row("expense", "Deposit", 150_000),
    ]);
    expect(summary.income_categories).toHaveLength(1);
    expect(summary.expense_categories).toHaveLength(1);
    expect(summary.income_categories[0].total_cents).toBe(200_000);
    expect(summary.expense_categories[0].total_cents).toBe(150_000);
  });

  it("orders categories biggest first, ties alphabetically", () => {
    const summary = summarizeExpenses([
      row("expense", "Zinc", 5_000),
      row("expense", "Alpha", 5_000),
      row("expense", "Middle", 9_000),
    ]);
    expect(summary.expense_categories.map((c) => c.category)).toEqual([
      "Middle",
      "Alpha",
      "Zinc",
    ]);
  });

  it("stays exact on cent-level amounts (no floating point anywhere)", () => {
    // 0.01 + 0.02 + 0.03 is the classic float trap; in cents it is just 6.
    const summary = summarizeExpenses([
      row("expense", "Odds", 1),
      row("expense", "Odds", 2),
      row("expense", "Odds", 3),
    ]);
    expect(summary.expense_cents).toBe(6);
    expect(Number.isInteger(summary.expense_cents)).toBe(true);
  });

  it("survives amounts near the safe-integer ceiling", () => {
    const summary = summarizeExpenses([
      row("income", "Sale", 900_000_000_00),
      row("expense", "Fees", 45_000_000_00),
    ]);
    expect(summary.net_cents).toBe(855_000_000_00);
    expect(Number.isSafeInteger(summary.net_cents)).toBe(true);
  });
});

describe("categoryShare", () => {
  it("is the category's fraction of its direction's total", () => {
    const total = {
      kind: "expense" as const,
      category: "Repairs",
      total_cents: 2_500,
      count: 1,
    };
    expect(categoryShare(total, 10_000)).toBe(0.25);
  });

  it("is zero rather than NaN when there is nothing to divide by", () => {
    const total = {
      kind: "expense" as const,
      category: "Repairs",
      total_cents: 0,
      count: 0,
    };
    expect(categoryShare(total, 0)).toBe(0);
  });
});

describe("bucketExpensesByMonth", () => {
  it("groups by calendar month, oldest first", () => {
    const months = bucketExpensesByMonth([
      row("expense", "Repairs", 5_000, "2026-03-31"),
      row("income", "Rent", 185_000, "2026-01-01"),
      row("expense", "Utilities", 7_500, "2026-01-28"),
      row("income", "Rent", 185_000, "2026-03-01"),
    ]);

    expect(months).toEqual([
      { month: "2026-01", income_cents: 185_000, expense_cents: 7_500 },
      { month: "2026-03", income_cents: 185_000, expense_cents: 5_000 },
    ]);
  });

  it("omits months with no transactions rather than inventing zeroes", () => {
    const months = bucketExpensesByMonth([
      row("income", "Rent", 1_000, "2026-01-05"),
      row("income", "Rent", 1_000, "2026-04-05"),
    ]);
    expect(months.map((m) => m.month)).toEqual(["2026-01", "2026-04"]);
  });
});

describe("resolveReportRange", () => {
  const today = "2026-08-07";

  it("defaults to month to date", () => {
    const range = resolveReportRange({}, today);
    expect(range).toMatchObject({
      period: "mtd",
      from: "2026-08-01",
      to: today,
      label: "Month to date",
    });
  });

  it("resolves year to date from the start of the year", () => {
    expect(resolveReportRange({ period: "ytd" }, today)).toMatchObject({
      period: "ytd",
      from: "2026-01-01",
      to: today,
    });
  });

  it("leaves 'all' open at both ends", () => {
    expect(resolveReportRange({ period: "all" }, today)).toMatchObject({
      period: "all",
      from: null,
      to: null,
    });
  });

  it("prefers explicit dates over any named period", () => {
    const range = resolveReportRange(
      { period: "ytd", from: "2026-04-01", to: "2026-06-30" },
      today,
    );
    expect(range.period).toBe("custom");
    expect(range.from).toBe("2026-04-01");
    expect(range.to).toBe("2026-06-30");
  });

  it("swaps a backwards range instead of returning nothing", () => {
    const range = resolveReportRange(
      { from: "2026-06-30", to: "2026-04-01" },
      today,
    );
    expect(range.from).toBe("2026-04-01");
    expect(range.to).toBe("2026-06-30");
  });

  it("ignores malformed dates", () => {
    const range = resolveReportRange({ from: "last-tuesday" }, today);
    expect(range.period).toBe("mtd");
    expect(range.from).toBe("2026-08-01");
  });

  it("round-trips through the download query string", () => {
    const range = resolveReportRange({ period: "ytd" }, today);
    expect(reportRangeQuery(range)).toBe("from=2026-01-01&to=2026-08-07");
    expect(reportRangeQuery(resolveReportRange({ period: "all" }, today))).toBe(
      "period=all",
    );
  });
});

describe("expenseCsvRows", () => {
  it("ends with one totals row matching the summary exactly", () => {
    const rows = [
      { ...row("income", "Rent", 185_000, "2026-03-01"), vendor: null, description: null },
      { ...row("expense", "Repairs", 24_075, "2026-03-04"), vendor: null, description: null },
    ];
    const summary = summarizeExpenses(rows);
    const csv = expenseCsvRows(rows, summary);

    expect(csv).toHaveLength(4); // header + 2 rows + totals
    expect(csv[csv.length - 1]).toEqual([
      "Totals",
      "",
      "",
      "",
      "",
      "",
      "1850.00",
      "240.75",
      "1609.25",
    ]);
  });
});
