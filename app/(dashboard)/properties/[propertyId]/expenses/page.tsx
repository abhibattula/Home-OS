import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChartNoAxesColumn, CircleAlert, Paperclip, Pencil, Trash2, Wallet } from "lucide-react";

import { listDocuments } from "@/lib/db/documents";
import { deleteExpense, listExpenses } from "@/lib/db/expenses";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { listUnits } from "@/lib/db/structure";
import { createClient } from "@/lib/supabase/server";
import { formatIsoDate } from "@/lib/utils/format";
import { formatCents } from "@/lib/utils/money";
import { summarizeExpenses } from "@/lib/utils/reports";
import { cn } from "@/lib/utils";
import { RECURRENCE_LABELS } from "@/lib/validators/appliance";
import { ExpenseDialog } from "@/components/features/expenses/ExpenseDialog";
import { ConfirmDeleteDialog } from "@/components/features/shared/ConfirmDeleteDialog";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const FILTERS = [
  { value: null, label: "Everything" },
  { value: "expense", label: "Money out" },
  { value: "income", label: "Money in" },
] as const;

/**
 * The ledger (T035, FR-013) — every pound in and out of one property.
 *
 * Owner|manager only, and not because this page says so: the `expenses`
 * policies have no tenant path at all, so a portal member reading this table
 * would see an empty one. The redirect below just spares them the trip.
 */
export default async function PropertyExpensesPage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ propertyId }, query] = await Promise.all([params, searchParams]);
  const error = typeof query.error === "string" ? query.error : undefined;
  const kind =
    query.kind === "expense" || query.kind === "income" ? query.kind : undefined;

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
  const rental = property.mode === "rental";
  const [rows, units, documents] = await Promise.all([
    listExpenses(propertyId, { kind }),
    rental ? listUnits(propertyId) : Promise.resolve([]),
    listDocuments(propertyId),
  ]);

  const summary = summarizeExpenses(rows);
  const basePath = `/properties/${propertyId}/expenses`;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">Expenses</p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      {error ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter transactions" className="flex flex-wrap gap-2">
          {FILTERS.map((filter) => {
            const active = (query.kind ?? null) === filter.value;
            return (
              <Link
                key={filter.label}
                href={filter.value ? `${basePath}?kind=${filter.value}` : basePath}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "rounded-4xl border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                  active
                    ? "border-cedar/40 bg-cedar/10 text-cedar"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {filter.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            render={<Link href={`${basePath}/reports`} />}
          >
            <ChartNoAxesColumn data-icon="inline-start" />
            Reports
          </Button>
          <ExpenseDialog
            propertyId={propertyId}
            units={units}
            documents={documents}
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <Wallet className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>Nothing recorded yet</CardTitle>
            <CardDescription className="max-w-sm">
              Log what you spend and what comes in. A few entries is all it
              takes before the report starts answering questions worth asking.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ExpenseDialog
              propertyId={propertyId}
              units={units}
              documents={documents}
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="grid gap-1.5">
                <CardTitle>
                  {summary.count} transaction{summary.count === 1 ? "" : "s"}
                </CardTitle>
                <CardDescription>
                  {formatCents(summary.income_cents)} in ·{" "}
                  {formatCents(summary.expense_cents)} out
                </CardDescription>
              </div>
              <p
                className={cn(
                  "text-lg font-medium tabular-nums",
                  summary.net_cents < 0 ? "text-destructive" : "text-cedar",
                )}
              >
                {summary.net_cents < 0 ? "−" : "+"}
                {formatCents(Math.abs(summary.net_cents))}
              </p>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Date
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Transaction
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Category
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    Amount
                  </th>
                  <th scope="col" className="py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pr-3 align-top whitespace-nowrap tabular-nums">
                      {formatIsoDate(row.incurred_on)}
                    </td>
                    <td className="py-2.5 pr-3 align-top">
                      <p className="font-medium">
                        {row.vendor ?? (row.kind === "income" ? "Income" : "Expense")}
                      </p>
                      {row.description ? (
                        <p className="text-xs text-muted-foreground">
                          {row.description}
                        </p>
                      ) : null}
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        {row.unit ? (
                          <span className="text-xs text-muted-foreground">
                            {row.unit.name}
                          </span>
                        ) : null}
                        {row.recurrence !== "none" ? (
                          <Badge variant="outline" className="text-muted-foreground">
                            {RECURRENCE_LABELS[row.recurrence]}
                            {row.next_occurs_on
                              ? ` · next ${formatIsoDate(row.next_occurs_on)}`
                              : ""}
                          </Badge>
                        ) : null}
                        {row.receipt ? (
                          <Link
                            href={`/properties/${propertyId}/documents/${row.receipt.id}`}
                            className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-3 hover:text-cedar"
                          >
                            <Paperclip className="size-3" />
                            {row.receipt.title}
                          </Link>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 align-top">
                      <Badge variant="secondary">{row.category}</Badge>
                    </td>
                    <td
                      className={cn(
                        "py-2.5 pr-3 text-right align-top whitespace-nowrap tabular-nums",
                        row.kind === "income" ? "text-cedar" : undefined,
                      )}
                    >
                      {row.kind === "income" ? "+" : "−"}
                      {formatCents(row.amount_cents)}
                    </td>
                    <td className="py-2.5 align-top">
                      <div className="flex items-center justify-end gap-1">
                        <ExpenseDialog
                          propertyId={propertyId}
                          units={units}
                          documents={documents}
                          expense={row}
                          trigger={
                            <Button variant="ghost" size="icon-sm">
                              <Pencil />
                              <span className="sr-only">
                                Edit transaction on {row.incurred_on}
                              </span>
                            </Button>
                          }
                        />
                        <ConfirmDeleteDialog
                          action={deleteExpense}
                          fields={{ id: row.id, propertyId }}
                          title="Delete this transaction?"
                          description="It disappears from the ledger and every report built on it. There is no undo."
                          confirmLabel="Delete transaction"
                          trigger={
                            <Button variant="ghost" size="icon-sm">
                              <Trash2 />
                              <span className="sr-only">
                                Delete transaction on {row.incurred_on}
                              </span>
                            </Button>
                          }
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
