import { notFound, redirect } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";

import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { deleteUnit, listUnits } from "@/lib/db/structure";
import { createClient } from "@/lib/supabase/server";
import { formatCents } from "@/lib/utils/money";
import { ConfirmDeleteDialog } from "@/components/features/shared/ConfirmDeleteDialog";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { UnitDialog } from "@/components/features/structure/UnitDialog";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/** "2 bd · 1.5 ba · 900 sq ft" from whatever was filled in. */
function unitSpecs(unit: {
  bedrooms: number | null;
  bathrooms: number | null;
  sqft: number | null;
}): string | null {
  const parts = [
    unit.bedrooms === null ? null : `${unit.bedrooms} bd`,
    unit.bathrooms === null ? null : `${unit.bathrooms} ba`,
    unit.sqft === null ? null : `${unit.sqft.toLocaleString("en-US")} sq ft`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Units (T031, FR-008) — rental mode only. Home properties have rooms, so a
 * mismatched URL bounces to the overview rather than showing an empty shell.
 */
export default async function PropertyUnitsPage({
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
  if (property.mode !== "rental") {
    redirect(`/properties/${propertyId}`);
  }

  const units = await listUnits(propertyId);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">Units</p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle>Units</CardTitle>
              <CardDescription>
                Leases, tenants and expenses all hang off a unit.
              </CardDescription>
            </div>
            <UnitDialog propertyId={propertyId} />
          </div>
        </CardHeader>
        <CardContent>
          {units.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center">
              <p className="text-sm font-medium">No units yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                Add the first unit — even a single-family rental is one unit.
                Tenant invitations and leases unlock as soon as one exists.
              </p>
              <div className="mt-4 flex justify-center">
                <UnitDialog propertyId={propertyId} />
              </div>
            </div>
          ) : (
            <ul className="grid gap-2">
              {units.map((unit) => {
                const specs = unitSpecs(unit);
                return (
                  <li
                    key={unit.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{unit.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {specs ?? "No details recorded yet"}
                      </p>
                    </div>
                    <p className="text-sm tabular-nums">
                      {unit.market_rent_cents === null ? (
                        <span className="text-muted-foreground">
                          No market rent
                        </span>
                      ) : (
                        <>
                          {formatCents(unit.market_rent_cents)}
                          <span className="text-muted-foreground">/mo</span>
                        </>
                      )}
                    </p>
                    <div className="flex items-center gap-1">
                      <UnitDialog
                        propertyId={propertyId}
                        unit={unit}
                        trigger={
                          <Button variant="ghost" size="icon-sm">
                            <Pencil />
                            <span className="sr-only">Edit {unit.name}</span>
                          </Button>
                        }
                      />
                      <ConfirmDeleteDialog
                        action={deleteUnit}
                        fields={{ id: unit.id, propertyId }}
                        title={`Delete ${unit.name}?`}
                        description="This also deletes every lease recorded against the unit. Tenants scoped to it keep their membership but lose the unit link. There is no undo."
                        confirmLabel="Delete unit"
                        trigger={
                          <Button variant="ghost" size="icon-sm">
                            <Trash2 />
                            <span className="sr-only">Delete {unit.name}</span>
                          </Button>
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
