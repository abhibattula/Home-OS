"use client";
/**
 * Create / edit an appliance (T033, FR-011). One dialog for both — passing an
 * `appliance` pre-fills it.
 *
 * Placement follows the property's mode: a rental places appliances in a unit,
 * a home places them in a room. Both columns exist on the row, so switching a
 * property's mode never orphans anything.
 */
import * as React from "react";
import { Plus } from "lucide-react";

import {
  createAppliance,
  updateAppliance,
  type ApplianceWithWarranties,
} from "@/lib/db/appliances";
import type { Enums, Tables } from "@/lib/db";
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

export function ApplianceDialog({
  propertyId,
  mode,
  rooms = [],
  units = [],
  appliance,
  trigger,
}: {
  propertyId: string;
  mode: Enums<"property_mode">;
  rooms?: Pick<Tables<"rooms">, "id" | "name">[];
  units?: Pick<Tables<"units">, "id" | "name">[];
  appliance?: ApplianceWithWarranties;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const editing = Boolean(appliance);
  const [open, setOpen] = React.useState(false);
  const { onSubmit, pending, error } = useDialogAction(
    editing ? updateAppliance : createAppliance,
    () => setOpen(false),
  );

  const rental = mode === "rental";
  const places = rental ? units : rooms;
  const placeField = rental ? "unit_id" : "room_id";
  const placeLabel = rental ? "Unit" : "Room";
  const fieldId = (name: string) => `appliance-${appliance?.id ?? "new"}-${name}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button>
              <Plus data-icon="inline-start" />
              New appliance
            </Button>
          )
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Edit appliance" : "New appliance"}
          </DialogTitle>
          <DialogDescription>
            Only the name is required — but a purchase date and expected life
            are what turn this list into age warnings.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          {appliance ? (
            <input type="hidden" name="id" value={appliance.id} />
          ) : null}
          {/* The mode that is not in play keeps its stored value. */}
          <input
            type="hidden"
            name={rental ? "room_id" : "unit_id"}
            value={(rental ? appliance?.room_id : appliance?.unit_id) ?? ""}
          />
          <input
            type="hidden"
            name="manual_document_id"
            value={appliance?.manual_document_id ?? ""}
          />

          <div className="grid gap-2">
            <Label htmlFor={fieldId("name")}>Name</Label>
            <Input
              id={fieldId("name")}
              name="name"
              defaultValue={appliance?.name ?? ""}
              placeholder="Furnace"
              maxLength={120}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("brand")}>Brand</Label>
              <Input
                id={fieldId("brand")}
                name="brand"
                defaultValue={appliance?.brand ?? ""}
                placeholder="Carrier"
                maxLength={120}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId("model_number")}>Model</Label>
              <Input
                id={fieldId("model_number")}
                name="model_number"
                defaultValue={appliance?.model_number ?? ""}
                placeholder="59SC5A"
                maxLength={120}
              />
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("serial_number")}>Serial number</Label>
            <Input
              id={fieldId("serial_number")}
              name="serial_number"
              defaultValue={appliance?.serial_number ?? ""}
              maxLength={120}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("place")}>{placeLabel}</Label>
            <select
              id={fieldId("place")}
              name={placeField}
              defaultValue={
                (rental ? appliance?.unit_id : appliance?.room_id) ?? ""
              }
              className={selectClass}
            >
              <option value="">
                {places.length === 0
                  ? `No ${placeLabel.toLowerCase()}s yet`
                  : `Whole property`}
              </option>
              {places.map((place) => (
                <option key={place.id} value={place.id}>
                  {place.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor={fieldId("purchase_date")}>Purchased</Label>
              <Input
                id={fieldId("purchase_date")}
                name="purchase_date"
                type="date"
                defaultValue={appliance?.purchase_date ?? ""}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={fieldId("purchase_price")}>Price paid</Label>
              <Input
                id={fieldId("purchase_price")}
                name="purchase_price"
                inputMode="decimal"
                placeholder="0.00"
                defaultValue={centsToInput(appliance?.purchase_price_cents)}
              />
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("expected_lifespan_years")}>
              Expected life (years)
            </Label>
            <Input
              id={fieldId("expected_lifespan_years")}
              name="expected_lifespan_years"
              type="number"
              min={1}
              max={100}
              step={1}
              inputMode="numeric"
              placeholder="15"
              defaultValue={appliance?.expected_lifespan_years ?? ""}
            />
            <p className="text-xs text-muted-foreground">
              A furnace is about 15–20 years, a dishwasher about 10. HomeOS
              flags the appliance once it passes this.
            </p>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Saving…" : editing ? "Save changes" : "Add appliance"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
