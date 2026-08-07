"use client";
/**
 * Danger-zone delete confirm (T020). Deletion cascades memberships,
 * invitations, and (in later milestones) everything hanging off the property.
 */
import { deleteProperty } from "@/lib/db/properties";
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

export function DeletePropertyDialog({
  propertyId,
  propertyName,
}: {
  propertyId: string;
  propertyName: string;
}) {
  return (
    <Dialog>
      <DialogTrigger
        render={<Button variant="destructive">Delete property</Button>}
      />
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Delete {propertyName}?</DialogTitle>
          <DialogDescription>
            This permanently deletes the property, its memberships, and
            invitations. There is no undo.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Cancel</Button>} />
          <form action={deleteProperty}>
            <input type="hidden" name="id" value={propertyId} />
            <Button type="submit" variant="destructive">
              Delete forever
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
