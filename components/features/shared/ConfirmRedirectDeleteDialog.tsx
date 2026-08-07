"use client";
/**
 * Destructive confirm for a row you are currently *looking at* (T033/T034).
 *
 * The sibling ConfirmDeleteDialog keeps you on the page and reports failure
 * inline. That cannot work on a detail page: once the record is gone there is
 * no page left to report to. So these actions return `void` and redirect —
 * on success to the list, on failure to the list with `?error=` — and the form
 * posts straight to them, exactly like DeleteLeaseDialog does.
 */
import * as React from "react";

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

export function ConfirmRedirectDeleteDialog({
  action,
  fields,
  title,
  description,
  trigger,
  triggerLabel = "Delete",
  confirmLabel = "Delete forever",
}: {
  action: (formData: FormData) => Promise<void>;
  fields: Record<string, string>;
  title: string;
  description: string;
  trigger?: React.ReactElement<Record<string, unknown>>;
  triggerLabel?: string;
  confirmLabel?: string;
}) {
  return (
    <Dialog>
      <DialogTrigger
        render={
          trigger ?? <Button variant="destructive">{triggerLabel}</Button>
        }
      />
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <form action={action}>
            {Object.entries(fields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <Button type="submit" variant="destructive">
              {confirmLabel}
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
