/**
 * Expense / income validators (T035, FR-013). Shared by the money forms now,
 * the CSV export, and the assistant's "log an expense" tool later.
 *
 * Mirrors supabase/migrations/0005_assets_docs_money.sql: one table carries
 * both directions of money (`kind`), amounts are strictly positive integer
 * cents in both directions — the sign lives in `kind`, never in the number —
 * and `category` is free text so a landlord's chart of accounts is their own.
 *
 * The recurrence rule is deliberately app-side (data-model.md §Validation
 * rules): a recurring transaction must say when it next occurs, because that
 * date is what the daily materializer reads.
 */
import { z } from "zod";

import {
  isoDate,
  moneyCents,
  optionalIsoDate,
  optionalText,
  optionalUuid,
  recurrence,
  txnKind,
  uuid,
} from "@/lib/validators/common";
import type { TxnKind } from "@/lib/validators/common";

export const TXN_KIND_LABELS: Record<TxnKind, string> = {
  expense: "Expense",
  income: "Income",
};

/** Starting points for the category field; the column stays free text. */
export const EXPENSE_CATEGORY_SUGGESTIONS = [
  "Repairs",
  "Maintenance",
  "Utilities",
  "Insurance",
  "Property tax",
  "Mortgage",
  "HOA",
  "Cleaning",
  "Landscaping",
  "Supplies",
  "Legal & professional",
  "Management fees",
  "Other",
] as const;

export const INCOME_CATEGORY_SUGGESTIONS = [
  "Rent",
  "Late fee",
  "Deposit",
  "Pet fee",
  "Parking",
  "Reimbursement",
  "Other",
] as const;

const expenseFields = z.object({
  unit_id: optionalUuid,
  kind: txnKind.default("expense"),
  category: z
    .string({ error: "Give the transaction a category." })
    .trim()
    .min(1, "Give the transaction a category.")
    .max(80, "Keep the category under 80 characters."),
  amount_cents: moneyCents,
  incurred_on: isoDate,
  vendor: optionalText(160),
  description: optionalText(2000),
  receipt_document_id: optionalUuid,
  recurrence: recurrence.default("none"),
  next_occurs_on: optionalIsoDate,
});

/** A repeating transaction has to say when it repeats next. */
function expenseShapeProblems(value: {
  recurrence?: string;
  next_occurs_on?: string | null;
}): Array<{ message: string; path: string[] }> {
  if (
    value.recurrence &&
    value.recurrence !== "none" &&
    !value.next_occurs_on
  ) {
    return [
      {
        message: "A repeating transaction needs its next date.",
        path: ["next_occurs_on"],
      },
    ];
  }
  return [];
}

export const expenseCreate = expenseFields
  .extend({ propertyId: uuid })
  .check((ctx) => {
    for (const problem of expenseShapeProblems(ctx.value)) {
      ctx.issues.push({
        code: "custom",
        message: problem.message,
        path: problem.path,
        input: ctx.value,
      });
    }
  });

/** Updates address a row by id — RLS resolves the property, so it is omitted. */
export const expenseUpdate = expenseFields
  .partial()
  .extend({ id: uuid })
  .check((ctx) => {
    for (const problem of expenseShapeProblems(ctx.value)) {
      ctx.issues.push({
        code: "custom",
        message: problem.message,
        path: problem.path,
        input: ctx.value,
      });
    }
  });

export type ExpenseCreate = z.infer<typeof expenseCreate>;
export type ExpenseUpdate = z.infer<typeof expenseUpdate>;
