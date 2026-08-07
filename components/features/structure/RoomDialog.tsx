"use client";
/**
 * Create / edit a room (T031) — the home-mode counterpart of UnitDialog.
 * `room_type` stays free text; the datalist only suggests the usual ones.
 */
import * as React from "react";
import { Plus } from "lucide-react";

import { createRoom, updateRoom } from "@/lib/db/structure";
import type { Tables } from "@/lib/db";
import { ROOM_TYPE_SUGGESTIONS } from "@/lib/validators/structure";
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

export function RoomDialog({
  propertyId,
  room,
  trigger,
}: {
  propertyId: string;
  room?: Tables<"rooms">;
  trigger?: React.ReactElement<Record<string, unknown>>;
}) {
  const editing = Boolean(room);
  const [open, setOpen] = React.useState(false);
  const { onSubmit, pending, error } = useDialogAction(
    editing ? updateRoom : createRoom,
    () => setOpen(false),
  );

  const fieldId = (name: string) => `room-${room?.id ?? "new"}-${name}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button>
              <Plus data-icon="inline-start" />
              New room
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit room" : "New room"}</DialogTitle>
          <DialogDescription>
            Rooms are where appliances, photos and upkeep live.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="grid gap-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          {room ? <input type="hidden" name="id" value={room.id} /> : null}

          <div className="grid gap-2">
            <Label htmlFor={fieldId("name")}>Name</Label>
            <Input
              id={fieldId("name")}
              name="name"
              defaultValue={room?.name ?? ""}
              placeholder="Primary bedroom"
              maxLength={120}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor={fieldId("room_type")}>Type</Label>
            <Input
              id={fieldId("room_type")}
              name="room_type"
              list="room-type-suggestions"
              defaultValue={room?.room_type ?? ""}
              placeholder="Bedroom"
              maxLength={60}
            />
            <datalist id="room-type-suggestions">
              {ROOM_TYPE_SUGGESTIONS.map((suggestion) => (
                <option key={suggestion} value={suggestion} />
              ))}
            </datalist>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Saving…" : editing ? "Save changes" : "Add room"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
