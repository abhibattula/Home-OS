"use server";
/**
 * Expense / income server actions (T035, FR-013) — the caller's RLS-scoped
 * client throughout.
 *
 * The books are landlord-only. Every policy on `expenses` in
 * 0005_assets_docs_money.sql is owner|manager, for every verb, with no tenant
 * or family path at all — so a portal member selecting expenses gets zero
 * rows, always, and this module needs no role check of its own to make that
 * true (data-model.md §RLS #2).
 *
 * `getExpenseReport` is the one query-and-aggregate pair in the app: the
 * report screen and the CSV route both call it, so the totals on screen and
 * the totals in the download cannot drift apart.
 */
import { revalidatePath } from "next/cache";

import type { Tables } from "@/lib/db";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  formCents,
  formOptionalString,
  formString,
  withFormErrors,
  type ActionState,
} from "@/lib/utils/form";
import {
  EMPTY_EXPENSE_SUMMARY,
  summarizeExpenses,
  type ExpenseSummary,
  type ReportRange,
} from "@/lib/utils/reports";
import { expenseCreate, expenseUpdate } from "@/lib/validators/expense";

export interface ExpenseWithLinks extends Tables<"expenses"> {
  unit: Pick<Tables<"units">, "id" | "name"> | null;
  receipt: Pick<Tables<"documents">, "id" | "title"> | null;
}

export interface ExpenseReport {
  range: ReportRange;
  rows: ExpenseWithLinks[];
  summary: ExpenseSummary;
}

const NO_ACCESS = "You need owner or manager access to change the books.";

const SELECT = "*, unit:units(id, name), receipt:documents(id, title)";

function revalidateExpenses(propertyId: string): void {
  revalidatePath(`/properties/${propertyId}/expenses`);
  revalidatePath(`/properties/${propertyId}/expenses/reports`);
  revalidatePath(`/properties/${propertyId}`);
}

/**
 * A one-off transaction has no next date, whatever the form happened to
 * carry — otherwise clearing "repeats" would leave a stale date behind for
 * the materializer to trip over.
 */
function parseExpenseFields(formData: FormData) {
  const repeats = formString(formData, "recurrence") || "none";
  return {
    unit_id: formOptionalString(formData, "unit_id"),
    kind: formString(formData, "kind") || undefined,
    category: formData.get("category"),
    amount_cents: formCents(formData, "amount", "Amount"),
    incurred_on: formString(formData, "incurred_on"),
    vendor: formOptionalString(formData, "vendor"),
    description: formOptionalString(formData, "description"),
    receipt_document_id: formOptionalString(formData, "receipt_document_id"),
    recurrence: repeats,
    next_occurs_on:
      repeats === "none" ? null : formOptionalString(formData, "next_occurs_on"),
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** Transactions for a property, newest first, optionally narrowed. */
export async function listExpenses(
  propertyId: string,
  options: {
    kind?: "expense" | "income";
    from?: string | null;
    to?: string | null;
  } = {},
): Promise<ExpenseWithLinks[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();

  let query = supabase
    .from("expenses")
    .select(SELECT)
    .eq("property_id", propertyId);
  if (options.kind) query = query.eq("kind", options.kind);
  if (options.from) query = query.gte("incurred_on", options.from);
  if (options.to) query = query.lte("incurred_on", options.to);

  const { data, error } = await query
    .order("incurred_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data as unknown as ExpenseWithLinks[];
}

/**
 * Rows for a period plus their totals — the single source used by the report
 * screen and by GET /api/export/expenses. Do not add up money anywhere else.
 */
export async function getExpenseReport(
  propertyId: string,
  range: ReportRange,
): Promise<ExpenseReport> {
  if (!isSupabaseConfigured()) {
    return { range, rows: [], summary: EMPTY_EXPENSE_SUMMARY };
  }

  const rows = await listExpenses(propertyId, {
    from: range.from,
    to: range.to,
  });
  return { range, rows, summary: summarizeExpenses(rows) };
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export async function createExpense(formData: FormData): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const parsed = expenseCreate.safeParse({
      propertyId: formString(formData, "propertyId"),
      ...parseExpenseFields(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const { propertyId: property_id, ...expense } = parsed.data;
    const supabase = await createClient();
    const { error } = await supabase
      .from("expenses")
      .insert({ ...expense, property_id });
    if (error) {
      return { error: error.code === "42501" ? NO_ACCESS : error.message };
    }

    revalidateExpenses(property_id);
    return { ok: true };
  });
}

export async function updateExpense(formData: FormData): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const propertyId = formString(formData, "propertyId");
    const parsed = expenseUpdate.safeParse({
      id: formString(formData, "id"),
      ...parseExpenseFields(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const { id, ...changes } = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("expenses")
      .update(changes)
      .eq("id", id)
      .select("id");
    if (error || !data || data.length === 0) {
      return { error: error?.message ?? NO_ACCESS };
    }

    revalidateExpenses(propertyId);
    return { ok: true };
  });
}

export async function deleteExpense(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const propertyId = formString(formData, "propertyId");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("expenses")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: error?.message ?? NO_ACCESS };
  }

  revalidateExpenses(propertyId);
  return { ok: true };
}
