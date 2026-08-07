"use client";
/**
 * Create / edit a unit (T031). One dialog serves both — passing a `unit` puts
 * it in edit mode and pre-fills the fields. Money is typed in dollars and
 * converted to integer cents server-side (lib/utils/form).
 */
import * as React from "react";
import { Plus } from "lucide-react";

import { createUnit, updateUnit } from "@/lib/db/structure";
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

/** Cents back to a plain dollar string for the number input. */
function centsToInput(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

export function UnitDialog({
  propertyId,
  unit,
  trigger,
}: {
  propertyId: string;
  unit?: Tables<"units">;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const editing = Boolean(unit);
  const [open, setOpen] = React.useState(false);
  const { onSubmit, pending, error } = useDialogAction(
    editing ? updateUnit : createUnit,
    () => setOpen(false),
  );

  const fieldId = (name: string) => `unit-${unit?.id ?? "new"}-${name}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button>
              <Plus data-icon="inline-start" />
              New unit
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit unit" : "New unit"}</DialogTitle>
          <DialogDescription>
            Units are what leases and tenants attach to. Only the name is
            required.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          {unit ? <input type="hidden" name="id" value={unit.id} /> : null}

          <div className="grid gap-2">
            <Label htmlFor={fieldId("name")}>Name</Label>
            <Input
              id={fieldId("name")}
              name="name"
              defaultValue={unit?.name ?? ""}
              placeholder="Unit 2B"
              maxLength={120}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("bedrooms")}>Beds</Label>
              <Input
                id={fieldId("bedrooms")}
                name="bedrooms"
                type="number"
                min={0}
                max={50}
                step={1}
                inputMode="numeric"
                defaultValue={unit?.bedrooms ?? ""}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId("bathrooms")}>Baths</Label>
              <Input
                id={fieldId("bathrooms")}
                name="bathrooms"
                type="number"
                min={0}
                step={0.5}
                inputMode="decimal"
                defaultValue={unit?.bathrooms ?? ""}
              />
            </div>
            <div className="col-span-2 grid gap-2">
              <Label htmlFor={fieldId("sqft")}>Square feet</Label>
              <Input
                id={fieldId("sqft")}
                name="sqft"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                defaultValue={unit?.sqft ?? ""}
              />
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("market_rent")}>Market rent</Label>
            <Input
              id={fieldId("market_rent")}
              name="market_rent"
              inputMode="decimal"
              placeholder="1,850.00"
              defaultValue={centsToInput(unit?.market_rent_cents ?? null)}
            />
            <p className="text-xs text-muted-foreground">
              What you would list it for today — the lease carries the rent
              actually charged.
            </p>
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
                : "Add unit"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
