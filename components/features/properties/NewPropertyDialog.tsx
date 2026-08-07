"use client";
/**
 * "New property" dialog with Home/Rental mode picker (T020, FR-002).
 * Submits to the createProperty server action; validation errors render
 * inline via useActionState. On success the action redirects to the new
 * property's overview.
 */
import * as React from "react";
import { Building2, House } from "lucide-react";

import { createProperty, type PropertyFormState } from "@/lib/db/properties";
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

const MODES = [
  {
    value: "home",
    label: "Home",
    description: "You live here — rooms, upkeep, warranties.",
    Icon: House,
  },
  {
    value: "rental",
    label: "Rental",
    description: "You rent it out — units, leases, tenants.",
    Icon: Building2,
  },
] as const;

export function NewPropertyDialog({
  defaultOpen = false,
  trigger,
}: {
  defaultOpen?: boolean;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const [state, formAction, pending] = React.useActionState<
    PropertyFormState,
    FormData
  >(createProperty, {});

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger ?? <Button>New property</Button>} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New property</DialogTitle>
          <DialogDescription>
            Pick a mode — it shapes the structure (rooms vs. units) and the
            tabs you&apos;ll see.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="grid gap-4">
          <div className="grid grid-cols-2 gap-2">
            {MODES.map(({ value, label, description, Icon }) => (
              <label
                key={value}
                className="group flex cursor-pointer flex-col gap-1.5 rounded-lg border border-border p-3 transition-colors has-checked:border-cedar has-checked:bg-cedar/5"
              >
                <input
                  type="radio"
                  name="mode"
                  value={value}
                  defaultChecked={value === "home"}
                  className="sr-only"
                />
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Icon className="size-4 text-muted-foreground group-has-checked:text-cedar" />
                  {label}
                </span>
                <span className="text-xs text-muted-foreground">
                  {description}
                </span>
              </label>
            ))}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="property-name">Name</Label>
            <Input
              id="property-name"
              name="name"
              placeholder="Maple Street Craftsman"
              maxLength={120}
              required
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="property-address1">Street address</Label>
            <Input
              id="property-address1"
              name="address_line1"
              autoComplete="address-line1"
              placeholder="41 Maple St (optional)"
            />
          </div>
          <div className="grid grid-cols-[1fr_5rem_6rem] gap-2">
            <div className="grid gap-2">
              <Label htmlFor="property-city">City</Label>
              <Input id="property-city" name="city" autoComplete="address-level2" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="property-state">State</Label>
              <Input id="property-state" name="state" autoComplete="address-level1" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="property-postal">ZIP</Label>
              <Input
                id="property-postal"
                name="postal_code"
                autoComplete="postal-code"
              />
            </div>
          </div>
          {state.error ? (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Creating…" : "Create property"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
