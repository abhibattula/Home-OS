import { notFound, redirect } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";

import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { deleteRoom, listRooms } from "@/lib/db/structure";
import { createClient } from "@/lib/supabase/server";
import { ConfirmDeleteDialog } from "@/components/features/shared/ConfirmDeleteDialog";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { RoomDialog } from "@/components/features/structure/RoomDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Rooms (T031, FR-008) — home mode only. Rentals have units, so a mismatched
 * URL bounces to the overview.
 */
export default async function PropertyRoomsPage({
  params,
}: {
  params: Promise<{ propertyId: string }>;
}) {
  const { propertyId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const membership = await getMembershipForProperty(supabase, user.id, propertyId);
  if (!membership) notFound();
  if (!MANAGEMENT_ROLES.includes(membership.role)) {
    redirect(`/portal/${propertyId}`);
  }

  const property = membership.property;
  if (property.mode !== "home") {
    redirect(`/properties/${propertyId}`);
  }

  const rooms = await listRooms(propertyId);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">Rooms</p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle>Rooms</CardTitle>
              <CardDescription>
                Map the house once, then file appliances and upkeep against the
                right room.
              </CardDescription>
            </div>
            <RoomDialog propertyId={propertyId} />
          </div>
        </CardHeader>
        <CardContent>
          {rooms.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center">
              <p className="text-sm font-medium">No rooms yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                Start with the rooms that hold something worth tracking — the
                kitchen, the utility room, the garage.
              </p>
              <div className="mt-4 flex justify-center">
                <RoomDialog propertyId={propertyId} />
              </div>
            </div>
          ) : (
            <ul className="grid gap-2">
              {rooms.map((room) => (
                <li
                  key={room.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border px-3 py-2.5"
                >
                  <p className="min-w-0 flex-1 truncate text-sm font-medium">
                    {room.name}
                  </p>
                  {room.room_type ? (
                    <Badge variant="secondary">{room.room_type}</Badge>
                  ) : null}
                  <div className="flex items-center gap-1">
                    <RoomDialog
                      propertyId={propertyId}
                      room={room}
                      trigger={
                        <Button variant="ghost" size="icon-sm">
                          <Pencil />
                          <span className="sr-only">Edit {room.name}</span>
                        </Button>
                      }
                    />
                    <ConfirmDeleteDialog
                      action={deleteRoom}
                      fields={{ id: room.id, propertyId }}
                      title={`Delete ${room.name}?`}
                      description="Appliances filed here keep existing but lose their room. There is no undo."
                      confirmLabel="Delete room"
                      trigger={
                        <Button variant="ghost" size="icon-sm">
                          <Trash2 />
                          <span className="sr-only">Delete {room.name}</span>
                        </Button>
                      }
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
