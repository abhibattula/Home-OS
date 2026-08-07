"use client";
/**
 * Create / edit a warranty on an appliance (T033, FR-011).
 *
 * An appliance can carry several policies (manufacturer plus an extended
 * plan), which is why the status chip on the list takes the best of them.
 * Leaving the expiry blank means open-ended cover, not "unknown" — the form
 * says so, because that distinction drives the reminders.
 */
import * as React from "react";
import { Plus } from "lucide-react";

import { createWarranty, updateWarranty } from "@/lib/db/appliances";
import type { Tables } from "@/lib/db";
import { parseWarrantyCoverage } from "@/lib/validators/appliance";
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

export function WarrantyDialog({
  propertyId,
  applianceId,
  warranty,
  trigger,
}: {
  propertyId: string;
  applianceId: string;
  warranty?: Tables<"warranties">;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const editing = Boolean(warranty);
  const [open, setOpen] = React.useState(false);
  const { onSubmit, pending, error } = useDialogAction(
    editing ? updateWarranty : createWarranty,
    () => setOpen(false),
  );

  const coverage = parseWarrantyCoverage(warranty?.coverage);
  const fieldId = (name: string) => `warranty-${warranty?.id ?? "new"}-${name}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button variant="outline" size="sm">
              <Plus data-icon="inline-start" />
              Add warranty
            </Button>
          )
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit warranty" : "New warranty"}</DialogTitle>
          <DialogDescription>
            Who covers this appliance, and until when.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="applianceId" value={applianceId} />
          {warranty ? (
            <input type="hidden" name="id" value={warranty.id} />
          ) : null}
          <input
            type="hidden"
            name="document_id"
            value={warranty?.document_id ?? ""}
          />

          <div className="grid gap-2">
            <Label htmlFor={fieldId("provider")}>Provider</Label>
            <Input
              id={fieldId("provider")}
              name="provider"
              defaultValue={warranty?.provider ?? ""}
              placeholder="Carrier — manufacturer"
              maxLength={120}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("policy_number")}>Policy number</Label>
            <Input
              id={fieldId("policy_number")}
              name="policy_number"
              defaultValue={warranty?.policy_number ?? ""}
              maxLength={120}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("starts_on")}>Starts</Label>
              <Input
                id={fieldId("starts_on")}
                name="starts_on"
                type="date"
                defaultValue={warranty?.starts_on ?? ""}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId("expires_on")}>Expires</Label>
              <Input
                id={fieldId("expires_on")}
                name="expires_on"
                type="date"
                defaultValue={warranty?.expires_on ?? ""}
              />
            </div>
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">
            Leave the expiry blank for lifetime cover.
          </p>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("coverage_notes")}>What it covers</Label>
            <textarea
              id={fieldId("coverage_notes")}
              name="coverage_notes"
              rows={3}
              maxLength={2000}
              defaultValue={coverage.notes ?? ""}
              placeholder="Parts and labour; excludes filters and consumables."
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Saving…" : editing ? "Save changes" : "Add warranty"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
