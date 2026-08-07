"use client";
/**
 * Remove-member confirm dialog (T023, FR-005). Removal flips status to
 * 'removed' — every RLS policy then treats them as a stranger immediately.
 */
import * as React from "react";
import { UserMinus } from "lucide-react";

import { removeMember } from "@/lib/db/invitations";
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

export function RemoveMemberDialog({
  memberId,
  propertyId,
  memberName,
}: {
  memberId: string;
  propertyId: string;
  memberName: string;
}) {
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`Remove ${memberName}`}>
            <UserMinus />
          </Button>
        }
      />
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Remove {memberName}?</DialogTitle>
          <DialogDescription>
            They immediately lose access to this property&apos;s data — the
            boundary is enforced at the database, not just hidden in the
            interface. You can invite them again later.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <form action={removeMember}>
            <input type="hidden" name="memberId" value={memberId} />
            <input type="hidden" name="propertyId" value={propertyId} />
            <Button type="submit" variant="destructive">
              Remove member
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
