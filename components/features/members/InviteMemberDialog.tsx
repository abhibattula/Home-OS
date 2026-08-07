"use client";
/**
 * Invite dialog (T023/T032, FR-003): email + role → createInvitation action.
 * On success shows the invite link — when email isn't configured (dev), the
 * copyable link IS the delivery mechanism.
 *
 * Tenant is only offered once the property has units (T032): a tenant's whole
 * RLS scope is `property_members.unit_id`, so the unit picker is required and
 * the option stays disabled until there is something to pick.
 */
import * as React from "react";
import { MailCheck, UserPlus } from "lucide-react";

import { createInvitation, type InviteFormState } from "@/lib/db/invitations";
import type { Tables } from "@/lib/db";
import { CopyButton } from "@/components/features/members/CopyButton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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

const ROLE_OPTIONS = [
  {
    value: "manager",
    label: "Manager",
    description: "Full management access, like you.",
  },
  {
    value: "tenant",
    label: "Tenant",
    description: "Portal scoped to one unit: their lease, requests, messages.",
  },
  {
    value: "family",
    label: "Family",
    description: "Simplified portal: maintenance + shared documents.",
  },
  {
    value: "contractor",
    label: "Contractor",
    description: "Sees and advances work assigned to them.",
  },
] as const;

export function InviteMemberDialog({
  propertyId,
  units = [],
}: {
  propertyId: string;
  units?: Pick<Tables<"units">, "id" | "name">[];
}) {
  const [open, setOpen] = React.useState(false);
  const [role, setRole] = React.useState<string>("family");
  const [state, formAction, pending] = React.useActionState<
    InviteFormState,
    FormData
  >(createInvitation, {});

  const hasUnits = units.length > 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button>
            <UserPlus data-icon="inline-start" />
            Invite
          </Button>
        }
      />
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite someone</DialogTitle>
          <DialogDescription>
            They&apos;ll get a single-use link that expires in 14 days.
          </DialogDescription>
        </DialogHeader>

        {state.ok && state.inviteUrl ? (
          <div className="grid gap-4">
            <Alert>
              <MailCheck />
              <AlertTitle>
                {state.emailSent
                  ? `Invitation emailed to ${state.invitedEmail}`
                  : "Invitation created"}
              </AlertTitle>
              <AlertDescription>
                {state.emailSent
                  ? "You can also share the link directly:"
                  : `Email isn't configured in this environment — share this dev invite link with ${state.invitedEmail} yourself:`}
              </AlertDescription>
            </Alert>
            <div className="flex items-center gap-2">
              <code
                data-testid="invite-link"
                className="min-w-0 flex-1 truncate rounded-lg border border-border bg-muted px-2.5 py-1.5 text-xs"
              >
                {state.inviteUrl}
              </code>
              <CopyButton value={state.inviteUrl} label="Copy" />
            </div>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        ) : (
          <form action={formAction} className="grid gap-4">
            <input type="hidden" name="propertyId" value={propertyId} />
            <div className="grid gap-2">
              <Label htmlFor="invite-email">Email</Label>
              <Input
                id="invite-email"
                name="email"
                type="email"
                placeholder="them@example.com"
                required
              />
            </div>
            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">Role</legend>
              {ROLE_OPTIONS.map((option) => {
                const disabled = option.value === "tenant" && !hasUnits;
                return (
                  <label
                    key={option.value}
                    className={
                      disabled
                        ? "flex items-start gap-2.5 rounded-lg border border-border p-2.5 opacity-60"
                        : "flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-2.5 transition-colors has-checked:border-cedar has-checked:bg-cedar/5"
                    }
                  >
                    <input
                      type="radio"
                      name="role"
                      value={option.value}
                      checked={role === option.value}
                      disabled={disabled}
                      onChange={() => setRole(option.value)}
                      className="mt-0.5 accent-cedar"
                    />
                    <span className="grid gap-0.5">
                      <span className="text-sm font-medium">{option.label}</span>
                      <span className="text-xs text-muted-foreground">
                        {disabled
                          ? "Add a unit on the Units tab first — a tenant is always scoped to one."
                          : option.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>

            {role === "tenant" && hasUnits ? (
              <div className="grid gap-2">
                <Label htmlFor="invite-unit">Unit</Label>
                <select
                  id="invite-unit"
                  name="unitId"
                  required
                  defaultValue={units[0]?.id ?? ""}
                  className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
                >
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">
                  This is what their access is pinned to — they will only ever
                  see this unit&apos;s lease and requests.
                </p>
              </div>
            ) : null}

            {state.error ? (
              <p role="alert" className="text-sm text-destructive">
                {state.error}
              </p>
            ) : null}
            <Button type="submit" disabled={pending} className="w-full">
              {pending ? "Creating invitation…" : "Send invitation"}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
