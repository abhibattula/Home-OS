"use client";
/**
 * Reusable destructive confirm (T031/T032/T037). The action is passed in as a
 * prop from the server component, so one dialog covers units, rooms, leases
 * and contractors; the dialog closes itself when the action reports success
 * and keeps the row on screen with an inline error when RLS says no.
 */
import * as React from "react";

import type { ActionState } from "@/lib/utils/form";
import { useDialogAction } from "@/components/features/shared/use-dialog-action";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function ConfirmDeleteDialog({
  action,
  fields,
  title,
  description,
  trigger,
  confirmLabel = "Delete",
}: {
  action: (formData: FormData) => Promise<ActionState>;
  fields: Record<string, string>;
  title: string;
  description: string;
  trigger?: React.ReactElement<Record<string, unknown>>;
  confirmLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const { onSubmit, pending, error } = useDialogAction(action, () =>
    setOpen(false),
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button variant="ghost" size="sm">
              Delete
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <form onSubmit={onSubmit}>
            {Object.entries(fields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Deleting…" : confirmLabel}
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
