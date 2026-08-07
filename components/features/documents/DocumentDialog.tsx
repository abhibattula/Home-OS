"use client";
/**
 * Edit a document's metadata (T034). The file itself is immutable — a new
 * version is a new upload — so this is title, category and who can see it.
 */
import * as React from "react";

import { updateDocument } from "@/lib/db/documents";
import { Constants, type Tables } from "@/lib/db";
import { DOC_CATEGORY_LABELS } from "@/lib/validators/document";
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

export function DocumentDialog({
  propertyId,
  document,
  trigger,
}: {
  propertyId: string;
  document: Tables<"documents">;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const [open, setOpen] = React.useState(false);
  const { onSubmit, pending, error } = useDialogAction(updateDocument, () =>
    setOpen(false),
  );

  const fieldId = (name: string) => `document-${document.id}-${name}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button variant="outline" size="sm">
              Edit
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit document</DialogTitle>
          <DialogDescription>
            Renaming is free — the file underneath does not move.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="id" value={document.id} />

          <div className="grid gap-2">
            <Label htmlFor={fieldId("title")}>Title</Label>
            <Input
              id={fieldId("title")}
              name="title"
              defaultValue={document.title}
              maxLength={200}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("category")}>Category</Label>
            <select
              id={fieldId("category")}
              name="category"
              defaultValue={document.category}
              className={selectClass}
            >
              {Constants.public.Enums.doc_category.map((value) => (
                <option key={value} value={value}>
                  {DOC_CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
          </div>

          <Label className="flex items-start gap-2.5 rounded-lg border border-border p-2.5 font-normal has-checked:border-cedar has-checked:bg-cedar/5">
            <input
              type="checkbox"
              name="shared_with_tenants"
              defaultChecked={document.shared_with_tenants}
              className="mt-0.5 accent-cedar"
            />
            <span className="grid gap-0.5">
              <span className="text-sm font-medium">Share with members</span>
              <span className="text-xs text-muted-foreground">
                Tenants and family see this in their portal.
              </span>
            </span>
          </Label>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
