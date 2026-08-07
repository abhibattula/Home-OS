import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, DoorClosed } from "lucide-react";

import { getMembershipForProperty } from "@/lib/db/memberships";
import { listRooms, listUnits } from "@/lib/db/structure";
import { createClient } from "@/lib/supabase/server";
import { MaintenanceRequestForm } from "@/components/features/maintenance/MaintenanceRequestForm";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Report a fault, from the portal (T053, FR-014).
 *
 * A tenant never chooses where: their membership is pinned to a unit, and the
 * INSERT policy in 0007_maintenance_chat.sql would refuse a request filed
 * against anyone else's anyway. So the form shows the unit rather than asking
 * for it — the UI agreeing with the database instead of discovering it.
 *
 * Family and contractor members are not unit-scoped, so they get the picker.
 */
export default async function PortalNewMaintenanceRequestPage({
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
  if (!membership) redirect("/login");

  const property = membership.property;
  const rental = property.mode === "rental";
  const [units, rooms] = await Promise.all([
    rental || membership.unit_id ? listUnits(propertyId) : Promise.resolve([]),
    rental ? Promise.resolve([]) : listRooms(propertyId),
  ]);

  const isTenant = membership.role === "tenant";
  const fixedUnit = isTenant
    ? (units.find((unit) => unit.id === membership.unit_id) ?? null)
    : null;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <Link
          href={`/portal/${propertyId}/maintenance`}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          Maintenance
        </Link>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Report an issue
        </h1>
        <p className="text-sm text-muted-foreground">{property.name}</p>
      </div>

      {isTenant && !fixedUnit ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <DoorClosed className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>No unit linked to your account</CardTitle>
            <CardDescription className="max-w-sm">
              Requests are filed against a unit, and yours has not been set yet.
              Ask your property manager to link it and this form will open.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <MaintenanceRequestForm
          propertyId={propertyId}
          mode={property.mode}
          units={units}
          rooms={rooms}
          fixedUnit={fixedUnit}
          listHref={`/portal/${propertyId}/maintenance`}
        />
      )}
    </div>
  );
}
