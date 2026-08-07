import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";

import { getExpenseReport } from "@/lib/db/expenses";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { formatCents } from "@/lib/utils/money";
import {
  bucketExpensesByMonth,
  categoryShare,
  reportRangeQuery,
  resolveReportRange,
} from "@/lib/utils/reports";
import { cn } from "@/lib/utils";
import {
  CategoryBreakdownChart,
  IncomeVsExpenseChart,
} from "@/components/features/expenses/ExpenseCharts";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const PERIODS = [
  { value: "mtd", label: "Month to date" },
  { value: "ytd", label: "Year to date" },
  { value: "all", label: "All time" },
] as const;

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "income" | "expense" | "net-positive" | "net-negative";
}) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle
          className={cn(
            "font-heading text-3xl tabular-nums",
            tone === "income" || tone === "net-positive" ? "text-cedar" : null,
            tone === "net-negative" ? "text-destructive" : null,
          )}
        >
          {value}
        </CardTitle>
        <CardDescription className="text-xs">{hint}</CardDescription>
      </CardHeader>
    </Card>
  );
}

/**
 * Money report (T035, FR-013).
 *
 * Every number on this page — and every number in the CSV the button
 * downloads — comes out of one call to `getExpenseReport`, which is the only
 * place in the app that adds money up. That is what makes "the totals match
 * the export" a property of the code rather than a promise.
 */
export default async function ExpenseReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ propertyId }, query] = await Promise.all([params, searchParams]);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const membership = await getMembershipForProperty(supabase, user.id, propertyId);
  if (!membership) notFound();
  if (!MANAGEMENT_ROLES.includes(membership.role)) {
    redirect(`/portal/${propertyId}`);
  }

  const property = membership.property;
  const range = resolveReportRange({
    period: typeof query.period === "string" ? query.period : null,
    from: typeof query.from === "string" ? query.from : null,
    to: typeof query.to === "string" ? query.to : null,
  });

  const { rows, summary } = await getExpenseReport(propertyId, range);
  const months = bucketExpensesByMonth(rows);
  const categories = [...summary.expense_categories, ...summary.income_categories];

  const basePath = `/properties/${propertyId}/expenses`;
  const exportHref = `/api/export/expenses?propertyId=${propertyId}&${reportRangeQuery(range)}`;

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 w-fit text-muted-foreground"
          render={<Link href={basePath} />}
        >
          <ArrowLeft data-icon="inline-start" />
          Back to the ledger
        </Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Money report
        </h1>
        <p className="text-sm text-muted-foreground">
          {property.name} · {range.label}
        </p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-3">
          <nav aria-label="Reporting period" className="flex flex-wrap gap-2">
            {PERIODS.map((period) => {
              const active = range.period === period.value;
              return (
                <Link
                  key={period.value}
                  href={`${basePath}/reports?period=${period.value}`}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "rounded-4xl border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                    active
                      ? "border-cedar/40 bg-cedar/10 text-cedar"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {period.label}
                </Link>
              );
            })}
          </nav>
          <form
            action={`${basePath}/reports`}
            method="get"
            className="flex flex-wrap items-end gap-2"
          >
            <div className="grid gap-1">
              <Label htmlFor="report-from" className="text-xs">
                From
              </Label>
              <Input
                id="report-from"
                name="from"
                type="date"
                defaultValue={range.from ?? ""}
                className="w-40"
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="report-to" className="text-xs">
                To
              </Label>
              <Input
                id="report-to"
                name="to"
                type="date"
                defaultValue={range.to ?? ""}
                className="w-40"
              />
            </div>
            <Button type="submit" variant="outline" size="sm">
              Apply range
            </Button>
          </form>
        </div>

        <Button
          variant="outline"
          size="sm"
          render={<a href={exportHref} download />}
        >
          <Download data-icon="inline-start" />
          Download CSV
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat
          label="Money in"
          value={formatCents(summary.income_cents)}
          hint={`${summary.income_categories.length} income categor${summary.income_categories.length === 1 ? "y" : "ies"}`}
          tone="income"
        />
        <Stat
          label="Money out"
          value={formatCents(summary.expense_cents)}
          hint={`${summary.expense_categories.length} expense categor${summary.expense_categories.length === 1 ? "y" : "ies"}`}
          tone="expense"
        />
        <Stat
          label="Net"
          value={`${summary.net_cents < 0 ? "−" : "+"}${formatCents(Math.abs(summary.net_cents))}`}
          hint={`${summary.count} transaction${summary.count === 1 ? "" : "s"} in this period`}
          tone={summary.net_cents < 0 ? "net-negative" : "net-positive"}
        />
      </div>

      {summary.count === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <CardTitle>Nothing in this period</CardTitle>
            <CardDescription className="max-w-sm">
              Widen the range, or record a transaction on the ledger and it will
              show up here immediately.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>In and out, month by month</CardTitle>
              <CardDescription>
                Rent against everything it costs to earn it.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <IncomeVsExpenseChart months={months} />
            </CardContent>
          </Card>

          {summary.expense_categories.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Where the money went</CardTitle>
                <CardDescription>
                  Spending by category over {range.label.toLowerCase()}.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CategoryBreakdownChart
                  categories={summary.expense_categories}
                  kind="expense"
                />
              </CardContent>
            </Card>
          ) : null}

          {summary.income_categories.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Where the money came from</CardTitle>
                <CardDescription>
                  Income by category over {range.label.toLowerCase()}.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CategoryBreakdownChart
                  categories={summary.income_categories}
                  kind="income"
                />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Every category</CardTitle>
              <CardDescription>
                The same figures as a table — this is what the CSV contains.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[28rem] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Category
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Direction
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      Entries
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      Total
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((category) => {
                    const share = categoryShare(
                      category,
                      category.kind === "income"
                        ? summary.income_cents
                        : summary.expense_cents,
                    );
                    return (
                      <tr
                        key={`${category.kind}-${category.category}`}
                        className="border-b border-border/60 last:border-0"
                      >
                        <td className="py-2 pr-3 font-medium">
                          {category.category}
                        </td>
                        <td className="py-2 pr-3 text-muted-foreground">
                          {category.kind === "income" ? "Money in" : "Money out"}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">
                          {category.count}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">
                          {formatCents(category.total_cents)}
                        </td>
                        <td className="py-2 text-right tabular-nums text-muted-foreground">
                          {Math.round(share * 100)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
