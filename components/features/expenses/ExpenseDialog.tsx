"use client";
/**
 * Quick-add / edit a transaction (T035, FR-013). One dialog for both money
 * directions — the kind switch swaps the wording and the category
 * suggestions, because "Rent" and "Repairs" never belong in the same list.
 *
 * Amounts stay positive in both directions; `kind` carries the sign, exactly
 * as the table does.
 */
import * as React from "react";
import { Plus } from "lucide-react";

import {
  createExpense,
  updateExpense,
  type ExpenseWithLinks,
} from "@/lib/db/expenses";
import { Constants, type Tables } from "@/lib/db";
import { RECURRENCE_LABELS } from "@/lib/validators/appliance";
import {
  EXPENSE_CATEGORY_SUGGESTIONS,
  INCOME_CATEGORY_SUGGESTIONS,
} from "@/lib/validators/expense";
import { useDialogAction } from "@/components/features/shared/use-dialog-action";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30";

function centsToInput(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? "" : (cents / 100).toFixed(2);
}

export function ExpenseDialog({
  propertyId,
  units = [],
  documents = [],
  expense,
  defaultKind = "expense",
  trigger,
}: {
  propertyId: string;
  units?: Pick<Tables<"units">, "id" | "name">[];
  documents?: Pick<Tables<"documents">, "id" | "title">[];
  expense?: ExpenseWithLinks;
  defaultKind?: "expense" | "income";
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const editing = Boolean(expense);
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState<string>(expense?.kind ?? defaultKind);
  const [repeats, setRepeats] = React.useState<string>(
    expense?.recurrence ?? "none",
  );
  const { onSubmit, pending, error } = useDialogAction(
    editing ? updateExpense : createExpense,
    () => setOpen(false),
  );

  const income = kind === "income";
  const suggestions = income
    ? INCOME_CATEGORY_SUGGESTIONS
    : EXPENSE_CATEGORY_SUGGESTIONS;
  const scope = expense?.id ?? "new";
  const fieldId = (name: string) => `expense-${scope}-${name}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button>
              <Plus data-icon="inline-start" />
              Add transaction
            </Button>
          )
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Edit transaction" : "New transaction"}
          </DialogTitle>
          <DialogDescription>
            Money out and money in share one ledger — that is what makes the
            report add up.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          {expense ? <input type="hidden" name="id" value={expense.id} /> : null}

          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Direction</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["expense", "income"] as const).map((value) => (
                <label
                  key={value}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-sm transition-colors has-checked:border-cedar has-checked:bg-cedar/5"
                >
                  <input
                    type="radio"
                    name="kind"
                    value={value}
                    checked={kind === value}
                    onChange={() => setKind(value)}
                    className="accent-cedar"
                  />
                  {value === "expense" ? "Money out" : "Money in"}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("amount")}>Amount</Label>
              <Input
                id={fieldId("amount")}
                name="amount"
                inputMode="decimal"
                placeholder="240.00"
                defaultValue={centsToInput(expense?.amount_cents)}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId("incurred_on")}>Date</Label>
              <Input
                id={fieldId("incurred_on")}
                name="incurred_on"
                type="date"
                defaultValue={expense?.incurred_on ?? ""}
                required
              />
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("category")}>Category</Label>
            <Input
              id={fieldId("category")}
              name="category"
              list={fieldId("category-options")}
              defaultValue={expense?.category ?? ""}
              placeholder={income ? "Rent" : "Repairs"}
              maxLength={80}
              required
            />
            <datalist id={fieldId("category-options")}>
              {suggestions.map((suggestion) => (
                <option key={suggestion} value={suggestion} />
              ))}
            </datalist>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("vendor")}>
              {income ? "From" : "Paid to"}
            </Label>
            <Input
              id={fieldId("vendor")}
              name="vendor"
              defaultValue={expense?.vendor ?? ""}
              placeholder={income ? "Alex Marlow" : "Rivera Plumbing"}
              maxLength={160}
            />
          </div>

          {units.length > 0 ? (
            <div className="grid gap-2">
              <Label htmlFor={fieldId("unit_id")}>Unit</Label>
              <select
                id={fieldId("unit_id")}
                name="unit_id"
                defaultValue={expense?.unit_id ?? ""}
                className={selectClass}
              >
                <option value="">Whole property</option>
                {units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor={fieldId("description")}>Note</Label>
            <textarea
              id={fieldId("description")}
              name="description"
              rows={2}
              maxLength={2000}
              defaultValue={expense?.description ?? ""}
              placeholder="Replaced the kitchen mixer tap."
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
            />
          </div>

          {documents.length > 0 ? (
            <div className="grid gap-2">
              <Label htmlFor={fieldId("receipt_document_id")}>Receipt</Label>
              <select
                id={fieldId("receipt_document_id")}
                name="receipt_document_id"
                defaultValue={expense?.receipt_document_id ?? ""}
                className={selectClass}
              >
                <option value="">No receipt attached</option>
                {documents.map((document) => (
                  <option key={document.id} value={document.id}>
                    {document.title}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("recurrence")}>Repeats</Label>
              <select
                id={fieldId("recurrence")}
                name="recurrence"
                value={repeats}
                onChange={(event) => setRepeats(event.currentTarget.value)}
                className={selectClass}
              >
                {Constants.public.Enums.recurrence.map((value) => (
                  <option key={value} value={value}>
                    {value === "none" ? "Does not repeat" : RECURRENCE_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            {repeats === "none" ? null : (
              <div className="grid gap-2">
                <Label htmlFor={fieldId("next_occurs_on")}>Next on</Label>
                <Input
                  id={fieldId("next_occurs_on")}
                  name="next_occurs_on"
                  type="date"
                  defaultValue={expense?.next_occurs_on ?? ""}
                  required
                />
              </div>
            )}
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending
              ? "Saving…"
              : editing
                ? "Save changes"
                : income
                  ? "Record income"
                  : "Record expense"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
