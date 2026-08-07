"use client";
/**
 * Lease status transitions with a confirm step (T032). The reachable targets
 * come from LEASE_TRANSITIONS, so the button row and the server-side guard
 * read from the same table. Activating a lease can collide with the
 * no-overlapping-active-leases constraint, which surfaces here as the action's
 * error message.
 */
import * as React from "react";

import { transitionLease } from "@/lib/db/leases";
import type { Enums } from "@/lib/db";
import {
  LEASE_TRANSITIONS,
  LEASE_TRANSITION_LABELS,
} from "@/lib/validators/lease";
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

const CONFIRM_COPY: Record<Enums<"lease_status">, string> = {
  draft: "Send this lease back to draft.",
  active:
    "This lease becomes the one in force for its unit. A unit can only hold one active lease at a time for overlapping dates.",
  ended:
    "The term is over. The lease stays on file for the record, and the unit is free for a new active lease.",
  renewed:
    "Marks this term as renewed. Create the follow-on lease separately so both terms stay on the record.",
};

function TransitionButton({
  leaseId,
  propertyId,
  target,
}: {
  leaseId: string;
  propertyId: string;
  target: Enums<"lease_status">;
}) {
  const [open, setOpen] = React.useState(false);
  const { onSubmit, pending, error } = useDialogAction(transitionLease, () =>
    setOpen(false),
  );

  const label = LEASE_TRANSITION_LABELS[target];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant={target === "active" ? "default" : "outline"} size="sm">
            {label}
          </Button>
        }
      />
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{label}?</DialogTitle>
          <DialogDescription>{CONFIRM_COPY[target]}</DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <form onSubmit={onSubmit}>
            <input type="hidden" name="id" value={leaseId} />
            <input type="hidden" name="propertyId" value={propertyId} />
            <input type="hidden" name="status" value={target} />
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : label}
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LeaseStatusActions({
  leaseId,
  propertyId,
  status,
}: {
  leaseId: string;
  propertyId: string;
  status: Enums<"lease_status">;
}) {
  const targets = LEASE_TRANSITIONS[status];
  if (targets.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        This lease has reached the end of its life — nothing left to change.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {targets.map((target) => (
        <TransitionButton
          key={target}
          leaseId={leaseId}
          propertyId={propertyId}
          target={target}
        />
      ))}
    </div>
  );
}
