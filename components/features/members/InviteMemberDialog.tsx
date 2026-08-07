"use client";
/**
 * Invite dialog (T023, FR-003): email + role → createInvitation action.
 * On success shows the invite link — when email isn't configured (dev), the
 * copyable link IS the delivery mechanism.
 *
 * TODO(T028): add the Tenant role option (+ unit picker) once units exist
 * (US2). invitations.unit_id references units, so tenant invites unlock there.
 */
import * as React from "react";
import { MailCheck, UserPlus } from "lucide-react";

import { createInvitation, type InviteFormState } from "@/lib/db/invitations";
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

export function InviteMemberDialog({ propertyId }: { propertyId: string }) {
  const [open, setOpen] = React.useState(false);
  const [state, formAction, pending] = React.useActionState<
    InviteFormState,
    FormData
  >(createInvitation, {});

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
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite someone</DialogTitle>
          <DialogDescription>
            They&apos;ll get a single-use link that expires in 14 days. Tenant
            invitations unlock when units arrive (US2).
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
              {ROLE_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-2.5 transition-colors has-checked:border-cedar has-checked:bg-cedar/5"
                >
                  <input
                    type="radio"
                    name="role"
                    value={option.value}
                    defaultChecked={option.value === "family"}
                    className="mt-0.5 accent-cedar"
                  />
                  <span className="grid gap-0.5">
                    <span className="text-sm font-medium">{option.label}</span>
                    <span className="text-xs text-muted-foreground">
                      {option.description}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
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
