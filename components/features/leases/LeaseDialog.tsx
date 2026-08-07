"use client";
/**
 * Create / edit a lease (T032, FR-009/FR-010). One dialog for both — passing a
 * `lease` pre-fills it.
 *
 * Occupants are a repeating group: `tenant_name` / `tenant_email` arrive as
 * parallel arrays and `tenant_primary` carries the index of the primary
 * tenant, which is how a lease can list people who have no account at all.
 * The overlapping-active-lease rule is a database exclusion constraint, so
 * that error arrives here as the server action's message.
 */
import * as React from "react";
import { Plus, X } from "lucide-react";

import { createLease, updateLease, type LeaseWithTenants } from "@/lib/db/leases";
import type { Tables } from "@/lib/db";
import { parseLeasePolicies } from "@/lib/validators/lease";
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

interface TenantRow {
  key: string;
  display_name: string;
  email: string;
}

function centsToInput(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? "" : (cents / 100).toFixed(2);
}

function initialTenants(lease?: LeaseWithTenants): TenantRow[] {
  if (!lease || lease.lease_tenants.length === 0) {
    return [{ key: "t0", display_name: "", email: "" }];
  }
  return lease.lease_tenants.map((tenant, index) => ({
    key: `t${index}`,
    display_name: tenant.display_name,
    email: tenant.email ?? "",
  }));
}

function initialPrimary(lease?: LeaseWithTenants): number {
  if (!lease) return 0;
  const index = lease.lease_tenants.findIndex((tenant) => tenant.is_primary);
  return index === -1 ? 0 : index;
}

const inputClass = "grid gap-2";

export function LeaseDialog({
  propertyId,
  units,
  lease,
  defaultUnitId,
  trigger,
}: {
  propertyId: string;
  units: Pick<Tables<"units">, "id" | "name">[];
  lease?: LeaseWithTenants;
  defaultUnitId?: string;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const editing = Boolean(lease);
  const [open, setOpen] = React.useState(false);
  const [tenants, setTenants] = React.useState<TenantRow[]>(() =>
    initialTenants(lease),
  );
  const [primary, setPrimary] = React.useState(() => initialPrimary(lease));
  const { onSubmit, pending, error } = useDialogAction(
    editing ? updateLease : createLease,
    () => setOpen(false),
  );

  const policies = parseLeasePolicies(lease?.policies);
  const fieldId = (name: string) => `lease-${lease?.id ?? "new"}-${name}`;

  function addTenant() {
    setTenants((rows) => [
      ...rows,
      { key: `t${Date.now()}`, display_name: "", email: "" },
    ]);
  }

  function removeTenant(index: number) {
    setTenants((rows) => rows.filter((_, i) => i !== index));
    setPrimary((current) => (current >= index && current > 0 ? current - 1 : current));
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button>
              <Plus data-icon="inline-start" />
              New lease
            </Button>
          )
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit lease" : "New lease"}</DialogTitle>
          <DialogDescription>
            Terms as written. A lease only blocks the unit once it is active.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          {lease ? <input type="hidden" name="id" value={lease.id} /> : null}

          <div className={inputClass}>
            <Label htmlFor={fieldId("unitId")}>Unit</Label>
            <select
              id={fieldId("unitId")}
              name="unitId"
              defaultValue={lease?.unit_id ?? defaultUnitId ?? ""}
              required
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
            >
              <option value="" disabled>
                Choose a unit
              </option>
              {units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </select>
          </div>

          {editing ? null : (
            <div className={inputClass}>
              <Label htmlFor={fieldId("status")}>Status</Label>
              <select
                id={fieldId("status")}
                name="status"
                defaultValue="draft"
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
              >
                <option value="draft">Draft — not in force yet</option>
                <option value="active">Active — this lease is in force</option>
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className={inputClass}>
              <Label htmlFor={fieldId("start_date")}>Start date</Label>
              <Input
                id={fieldId("start_date")}
                name="start_date"
                type="date"
                defaultValue={lease?.start_date ?? ""}
                required
              />
            </div>
            <div className={inputClass}>
              <Label htmlFor={fieldId("end_date")}>End date</Label>
              <Input
                id={fieldId("end_date")}
                name="end_date"
                type="date"
                defaultValue={lease?.end_date ?? ""}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className={inputClass}>
              <Label htmlFor={fieldId("rent_amount")}>Rent</Label>
              <Input
                id={fieldId("rent_amount")}
                name="rent_amount"
                inputMode="decimal"
                placeholder="1,850.00"
                defaultValue={centsToInput(lease?.rent_amount_cents)}
                required
              />
            </div>
            <div className={inputClass}>
              <Label htmlFor={fieldId("rent_due_day")}>Due day</Label>
              <Input
                id={fieldId("rent_due_day")}
                name="rent_due_day"
                type="number"
                min={1}
                max={31}
                step={1}
                inputMode="numeric"
                defaultValue={lease?.rent_due_day ?? 1}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className={inputClass}>
              <Label htmlFor={fieldId("deposit")}>Deposit</Label>
              <Input
                id={fieldId("deposit")}
                name="deposit"
                inputMode="decimal"
                placeholder="0.00"
                defaultValue={centsToInput(lease?.deposit_cents)}
              />
            </div>
            <div className={inputClass}>
              <Label htmlFor={fieldId("notice_period_days")}>
                Notice (days)
              </Label>
              <Input
                id={fieldId("notice_period_days")}
                name="notice_period_days"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                defaultValue={lease?.notice_period_days ?? 30}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className={inputClass}>
              <Label htmlFor={fieldId("late_fee")}>Late fee</Label>
              <Input
                id={fieldId("late_fee")}
                name="late_fee"
                inputMode="decimal"
                placeholder="0.00"
                defaultValue={centsToInput(lease?.late_fee_cents)}
              />
            </div>
            <div className={inputClass}>
              <Label htmlFor={fieldId("late_fee_grace_days")}>
                Grace (days)
              </Label>
              <Input
                id={fieldId("late_fee_grace_days")}
                name="late_fee_grace_days"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                defaultValue={lease?.late_fee_grace_days ?? 0}
              />
            </div>
          </div>

          <fieldset className="grid gap-3 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-medium">Policies</legend>
            <div className="flex flex-wrap gap-4">
              <Label className="font-normal">
                <input
                  type="checkbox"
                  name="pets_allowed"
                  defaultChecked={policies.pets_allowed}
                  className="accent-cedar"
                />
                Pets allowed
              </Label>
              <Label className="font-normal">
                <input
                  type="checkbox"
                  name="smoking_allowed"
                  defaultChecked={policies.smoking_allowed}
                  className="accent-cedar"
                />
                Smoking allowed
              </Label>
            </div>
            <div className={inputClass}>
              <Label htmlFor={fieldId("utilities_included")}>
                Utilities included
              </Label>
              <Input
                id={fieldId("utilities_included")}
                name="utilities_included"
                placeholder="Water, sewer, trash"
                maxLength={240}
                defaultValue={policies.utilities_included ?? ""}
              />
            </div>
            <div className={inputClass}>
              <Label htmlFor={fieldId("policy_notes")}>Other terms</Label>
              <textarea
                id={fieldId("policy_notes")}
                name="policy_notes"
                rows={2}
                maxLength={2000}
                defaultValue={policies.notes ?? ""}
                className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
              />
            </div>
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Occupants</legend>
            <p className="text-xs text-muted-foreground">
              Names are enough — an occupant does not need a HomeOS account.
              Invite them separately to give them the portal.
            </p>
            {tenants.map((tenant, index) => (
              <div key={tenant.key} className="flex items-center gap-2">
                <Input
                  name="tenant_name"
                  aria-label={`Occupant ${index + 1} name`}
                  placeholder="Full name"
                  maxLength={120}
                  defaultValue={tenant.display_name}
                  className="flex-1"
                />
                <Input
                  name="tenant_email"
                  type="email"
                  aria-label={`Occupant ${index + 1} email`}
                  placeholder="Email (optional)"
                  defaultValue={tenant.email}
                  className="flex-1"
                />
                <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                  <input
                    type="radio"
                    name="tenant_primary"
                    value={index}
                    checked={primary === index}
                    onChange={() => setPrimary(index)}
                    className="accent-cedar"
                  />
                  <span className="sr-only sm:not-sr-only">Primary</span>
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => removeTenant(index)}
                  disabled={tenants.length === 1}
                >
                  <X />
                  <span className="sr-only">Remove occupant {index + 1}</span>
                </Button>
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addTenant}
              >
                <Plus data-icon="inline-start" />
                Add occupant
              </Button>
            </div>
          </fieldset>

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
                : "Create lease"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
