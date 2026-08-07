import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { listRooms, listUnits } from "@/lib/db/structure";
import { createClient } from "@/lib/supabase/server";
import { MaintenanceRequestForm } from "@/components/features/maintenance/MaintenanceRequestForm";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";

/**
 * Log a maintenance request from the management side (T053, FR-014).
 *
 * The same form the tenant sees, minus the fixed unit: an owner reports
 * against a unit, a room, or the property as a whole. Owners file plenty of
 * their own work, and a request they logged themselves still gets the AI read,
 * still gets a thread, and still moves through the same states.
 */
export default async function NewMaintenanceRequestPage({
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
  const rental = property.mode === "rental";
  const [units, rooms] = await Promise.all([
    rental ? listUnits(propertyId) : Promise.resolve([]),
    rental ? Promise.resolve([]) : listRooms(propertyId),
  ]);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <Link
          href={`/properties/${propertyId}/maintenance`}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          Maintenance
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            Log a request
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">{property.name}</p>
      </div>

      <MaintenanceRequestForm
        propertyId={propertyId}
        mode={property.mode}
        units={units}
        rooms={rooms}
        listHref={`/properties/${propertyId}/maintenance`}
      />
    </div>
  );
}
