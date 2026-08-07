"use client";
/**
 * The two charts on the money report (T035, FR-013).
 *
 * Form follows the job. "How did money move month to month" is a comparison of
 * two named series over time — a grouped bar chart with a legend. "Where did
 * it go" is magnitude across categories, which is a single series, so it gets
 * one hue and direct value labels rather than a rainbow and a key.
 *
 * The two series colours were validated for colour-vision deficiency and for
 * contrast against both the light and the dark surface (adjacent-pair ΔE 10.9
 * deutan, 25.7 normal, ≥3:1 on both surfaces), which is why they are literal
 * hexes rather than the neutral --chart-* placeholders: those are grayscale
 * until the design pass lands, and grayscale cannot tell two series apart.
 * Everything else — grid, axes, tooltip — rides on theme variables so both
 * modes stay correct.
 */
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatCents } from "@/lib/utils/money";
import type { CategoryTotal, MonthTotal } from "@/lib/utils/reports";

/** Money in. Cedar-family green, pushed to a chroma the validator accepts. */
export const INCOME_COLOR = "#008060";
/** Money out. Warm clay — far enough from the green under protan/deutan. */
export const EXPENSE_COLOR = "#c2410c";

const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "0.5rem",
  color: "var(--popover-foreground)",
  fontSize: "0.75rem",
  padding: "0.5rem 0.625rem",
} as const;

/** "2026-03" → "Mar 2026" (UTC, so a date column never slips a month). */
function monthLabel(month: string): string {
  const [year, index] = month.split("-").map(Number);
  if (!year || !index) return month;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, index - 1, 1)));
}

/** Recharts hands tooltip values through as a loose union; narrow once here. */
function money(value: unknown): string {
  return formatCents(typeof value === "number" ? value : 0);
}

function axisMoney(cents: number): string {
  const dollars = cents / 100;
  if (Math.abs(dollars) >= 1000) {
    return `$${Math.round(dollars / 100) / 10}k`;
  }
  return `$${Math.round(dollars)}`;
}

export function IncomeVsExpenseChart({ months }: { months: MonthTotal[] }) {
  const data = months.map((month) => ({
    label: monthLabel(month.month),
    income: month.income_cents,
    expense: month.expense_cents,
  }));

  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} barGap={2} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
        <CartesianGrid
          vertical={false}
          stroke="var(--border)"
          strokeDasharray="3 3"
        />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={{ stroke: "var(--border)" }}
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
        />
        <YAxis
          tickFormatter={axisMoney}
          tickLine={false}
          axisLine={false}
          width={52}
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          contentStyle={tooltipStyle}
          labelStyle={{ color: "var(--popover-foreground)", fontWeight: 500 }}
          formatter={(value, name) => [
            money(value),
            name === "income" ? "Money in" : "Money out",
          ]}
        />
        <Legend
          verticalAlign="top"
          align="right"
          height={28}
          iconType="circle"
          iconSize={8}
          formatter={(value: string) => (
            <span style={{ color: "var(--muted-foreground)", fontSize: 12 }}>
              {value === "income" ? "Money in" : "Money out"}
            </span>
          )}
        />
        <Bar dataKey="income" fill={INCOME_COLOR} radius={[4, 4, 0, 0]} />
        <Bar dataKey="expense" fill={EXPENSE_COLOR} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function CategoryBreakdownChart({
  categories,
  kind,
}: {
  categories: CategoryTotal[];
  kind: "income" | "expense";
}) {
  const data = categories.map((category) => ({
    category: category.category,
    total: category.total_cents,
    label: formatCents(category.total_cents),
  }));
  const color = kind === "income" ? INCOME_COLOR : EXPENSE_COLOR;

  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 40)}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 4, right: 72, bottom: 4, left: 4 }}
      >
        <CartesianGrid
          horizontal={false}
          stroke="var(--border)"
          strokeDasharray="3 3"
        />
        <XAxis type="number" hide />
        <YAxis
          type="category"
          dataKey="category"
          width={120}
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          contentStyle={tooltipStyle}
          labelStyle={{ color: "var(--popover-foreground)", fontWeight: 500 }}
          formatter={(value) => [
            money(value),
            kind === "income" ? "Money in" : "Money out",
          ]}
        />
        <Bar dataKey="total" fill={color} radius={[0, 4, 4, 0]} barSize={18}>
          <LabelList
            dataKey="label"
            position="right"
            style={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
