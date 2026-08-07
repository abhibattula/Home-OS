"use client";
/**
 * Create / edit a contractor (T037). The phonebook is personal — no property
 * picker, no owner field: RLS pins every row to the caller.
 */
import * as React from "react";
import { Plus } from "lucide-react";

import { createContractor, updateContractor } from "@/lib/db/contractors";
import type { Tables } from "@/lib/db";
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

export function ContractorDialog({
  contractor,
  trigger,
}: {
  contractor?: Tables<"contractors">;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const editing = Boolean(contractor);
  const [open, setOpen] = React.useState(false);
  const { onSubmit, pending, error } = useDialogAction(
    editing ? updateContractor : createContractor,
    () => setOpen(false),
  );

  const fieldId = (name: string) =>
    `contractor-${contractor?.id ?? "new"}-${name}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button>
              <Plus data-icon="inline-start" />
              Add contractor
            </Button>
          )
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Edit contractor" : "Add contractor"}
          </DialogTitle>
          <DialogDescription>
            Your own list of people you call. They need no HomeOS account to be
            assigned work.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="grid gap-4">
          {contractor ? (
            <input type="hidden" name="id" value={contractor.id} />
          ) : null}

          <div className="grid gap-2">
            <Label htmlFor={fieldId("name")}>Name</Label>
            <Input
              id={fieldId("name")}
              name="name"
              defaultValue={contractor?.name ?? ""}
              placeholder="Dana Ruiz"
              maxLength={120}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("trade")}>Trade</Label>
            <Input
              id={fieldId("trade")}
              name="trade"
              defaultValue={contractor?.trade ?? ""}
              placeholder="Plumbing"
              maxLength={80}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("phone")}>Phone</Label>
              <Input
                id={fieldId("phone")}
                name="phone"
                type="tel"
                defaultValue={contractor?.phone ?? ""}
                placeholder="(555) 018-2244"
                maxLength={40}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId("email")}>Email</Label>
              <Input
                id={fieldId("email")}
                name="email"
                type="email"
                defaultValue={contractor?.email ?? ""}
                placeholder="dana@example.com"
              />
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("notes")}>Notes</Label>
            <textarea
              id={fieldId("notes")}
              name="notes"
              rows={3}
              maxLength={2000}
              defaultValue={contractor?.notes ?? ""}
              placeholder="Fast on emergencies, invoices monthly."
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
            />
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
                : "Add contractor"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
