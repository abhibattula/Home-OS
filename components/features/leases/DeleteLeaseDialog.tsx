"use client";
/**
 * Lease danger-zone confirm (T032). Deleting cascades the occupant rows; the
 * action redirects back to the lease list, so no local state is needed.
 */
import { deleteLease } from "@/lib/db/leases";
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

export function DeleteLeaseDialog({
  leaseId,
  propertyId,
}: {
  leaseId: string;
  propertyId: string;
}) {
  return (
    <Dialog>
      <DialogTrigger
        render={<Button variant="destructive">Delete lease</Button>}
      />
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Delete this lease?</DialogTitle>
          <DialogDescription>
            The lease and its occupant list are removed permanently. If the term
            is simply over, end it instead so the history survives.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <form action={deleteLease}>
            <input type="hidden" name="id" value={leaseId} />
            <input type="hidden" name="propertyId" value={propertyId} />
            <Button type="submit" variant="destructive">
              Delete forever
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
