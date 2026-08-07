/**
 * Money aggregation (T035/T036, FR-013) — the single source of the numbers.
 *
 * The report screen, the CSV export and (later) the assistant's "how did I do
 * last quarter" answer all call `summarizeExpenses`. Nothing else adds money
 * up. That is the whole point: a total that disagrees with the CSV beside it
 * is worse than no total at all.
 *
 * Everything here is integer cents and pure — no client, no clock unless one
 * is passed in — which is exactly what makes it testable
 * (tests/unit/reports.test.ts).
 */
import type { Enums } from "@/lib/db";
import type { CsvValue } from "@/lib/utils/csv";
import { todayIso } from "@/lib/utils/dates";
import { formatIsoDate } from "@/lib/utils/format";
import { centsToDecimalString } from "@/lib/utils/money";

/** The columns the aggregate actually reads — any expense row satisfies it. */
export interface ExpenseRowLike {
  kind: Enums<"txn_kind">;
  category: string;
  amount_cents: number;
  incurred_on: string;
}

export interface CategoryTotal {
  kind: Enums<"txn_kind">;
  category: string;
  total_cents: number;
  count: number;
}

export interface ExpenseSummary {
  count: number;
  income_cents: number;
  expense_cents: number;
  /** income − expense. Negative means the property cost more than it made. */
  net_cents: number;
  /** Biggest first, ties broken alphabetically so output is deterministic. */
  income_categories: CategoryTotal[];
  expense_categories: CategoryTotal[];
}

export const EMPTY_EXPENSE_SUMMARY: ExpenseSummary = {
  count: 0,
  income_cents: 0,
  expense_cents: 0,
  net_cents: 0,
  income_categories: [],
  expense_categories: [],
};

function sortCategories(totals: CategoryTotal[]): CategoryTotal[] {
  return totals.sort((a, b) => {
    if (a.total_cents !== b.total_cents) return b.total_cents - a.total_cents;
    return a.category.localeCompare(b.category);
  });
}

/**
 * Totals by category and the income-versus-expense picture for whatever rows
 * you hand it. Amounts stay positive in both directions — `kind` carries the
 * sign — so nothing here can lose a cent to floating point.
 */
export function summarizeExpenses(rows: ExpenseRowLike[]): ExpenseSummary {
  const buckets = new Map<string, CategoryTotal>();
  let income = 0;
  let expense = 0;

  for (const row of rows) {
    const amount = row.amount_cents;
    if (row.kind === "income") income += amount;
    else expense += amount;

    const key = `${row.kind}::${row.category}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.total_cents += amount;
      bucket.count += 1;
    } else {
      buckets.set(key, {
        kind: row.kind,
        category: row.category,
        total_cents: amount,
        count: 1,
      });
    }
  }

  const all = [...buckets.values()];
  return {
    count: rows.length,
    income_cents: income,
    expense_cents: expense,
    net_cents: income - expense,
    income_categories: sortCategories(all.filter((b) => b.kind === "income")),
    expense_categories: sortCategories(all.filter((b) => b.kind === "expense")),
  };
}

/** Share of the total a category represents, 0–1. Safe when the total is 0. */
export function categoryShare(
  total: CategoryTotal,
  overallCents: number,
): number {
  return overallCents === 0 ? 0 : total.total_cents / overallCents;
}

export interface MonthTotal {
  /** `YYYY-MM` — sortable, and what the axis label is derived from. */
  month: string;
  income_cents: number;
  expense_cents: number;
}

/**
 * The same rows bucketed by calendar month, oldest first — the shape the
 * in-versus-out chart plots. Months with no transactions are absent rather
 * than zero: an empty month is a gap in the record, not a month of nothing.
 */
export function bucketExpensesByMonth(rows: ExpenseRowLike[]): MonthTotal[] {
  const months = new Map<string, MonthTotal>();
  for (const row of rows) {
    const month = row.incurred_on.slice(0, 7);
    const bucket = months.get(month) ?? {
      month,
      income_cents: 0,
      expense_cents: 0,
    };
    if (row.kind === "income") bucket.income_cents += row.amount_cents;
    else bucket.expense_cents += row.amount_cents;
    months.set(month, bucket);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

// ---------------------------------------------------------------------------
// Reporting periods — shared by the report screen and the CSV route so a
// downloaded file always covers exactly what was on screen.
// ---------------------------------------------------------------------------

export type ReportPeriod = "mtd" | "ytd" | "all" | "custom";

export interface ReportRange {
  period: ReportPeriod;
  /** Inclusive ISO bounds; null means open-ended. */
  from: string | null;
  to: string | null;
  label: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isoOrNull(value: string | null | undefined): string | null {
  return value && ISO_DATE.test(value) ? value : null;
}

function rangeLabel(from: string | null, to: string | null): string {
  if (from && to) return `${formatIsoDate(from)} – ${formatIsoDate(to)}`;
  if (from) return `From ${formatIsoDate(from)}`;
  if (to) return `Up to ${formatIsoDate(to)}`;
  return "All time";
}

/**
 * Turn query parameters into a concrete range. An explicit from/to always
 * wins — a link someone bookmarked keeps meaning what it meant — otherwise
 * the named period is resolved against today.
 */
export function resolveReportRange(
  input: {
    period?: string | null;
    from?: string | null;
    to?: string | null;
  },
  today: string = todayIso(),
): ReportRange {
  const from = isoOrNull(input.from);
  const to = isoOrNull(input.to);

  if (from || to) {
    // A backwards range is a typo, not an empty report.
    const [start, end] = from && to && from > to ? [to, from] : [from, to];
    return { period: "custom", from: start, to: end, label: rangeLabel(start, end) };
  }

  switch (input.period) {
    case "all":
      return { period: "all", from: null, to: null, label: "All time" };
    case "ytd":
      return {
        period: "ytd",
        from: `${today.slice(0, 4)}-01-01`,
        to: today,
        label: "Year to date",
      };
    case "custom":
      // Asked for custom without giving dates — show everything rather than
      // an empty screen, and let them pick.
      return { period: "custom", from: null, to: null, label: "All time" };
    default:
      return {
        period: "mtd",
        from: `${today.slice(0, 7)}-01`,
        to: today,
        label: "Month to date",
      };
  }
}

// ---------------------------------------------------------------------------
// CSV shape (T036) — here rather than in the route handler so the totals row
// is provably the same aggregate the screen renders, and so it can be tested
// without standing up a request.
// ---------------------------------------------------------------------------

export const EXPENSE_CSV_COLUMNS = [
  "Date",
  "Kind",
  "Category",
  "Unit",
  "Vendor",
  "Description",
  "Income",
  "Expense",
  "Net",
] as const;

export interface ExpenseExportRow extends ExpenseRowLike {
  vendor: string | null;
  description: string | null;
  unit?: { name: string } | null;
}

/**
 * Header, one row per transaction, then a single totals row. Money is written
 * as plain decimals — no symbol, no grouping — so a spreadsheet reads the
 * Income / Expense / Net columns as numbers and its own SUM agrees with ours.
 */
export function expenseCsvRows(
  rows: ExpenseExportRow[],
  summary: ExpenseSummary,
): CsvValue[][] {
  const body: CsvValue[][] = [[...EXPENSE_CSV_COLUMNS]];

  for (const row of rows) {
    const income = row.kind === "income" ? row.amount_cents : 0;
    const expense = row.kind === "expense" ? row.amount_cents : 0;
    body.push([
      row.incurred_on,
      row.kind,
      row.category,
      row.unit?.name ?? "",
      row.vendor ?? "",
      row.description ?? "",
      centsToDecimalString(income),
      centsToDecimalString(expense),
      centsToDecimalString(income - expense),
    ]);
  }

  body.push([
    "Totals",
    "",
    "",
    "",
    "",
    "",
    centsToDecimalString(summary.income_cents),
    centsToDecimalString(summary.expense_cents),
    centsToDecimalString(summary.net_cents),
  ]);

  return body;
}

/** The query string that reproduces a range — used by the CSV download link. */
export function reportRangeQuery(range: ReportRange): string {
  const params = new URLSearchParams();
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  if (!range.from && !range.to) params.set("period", "all");
  return params.toString();
}
