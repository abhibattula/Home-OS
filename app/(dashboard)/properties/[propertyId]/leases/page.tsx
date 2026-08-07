import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronRight, CircleAlert } from "lucide-react";

import { listLeasesByUnit, type LeaseWithTenants } from "@/lib/db/leases";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { formatIsoDate } from "@/lib/utils/format";
import { formatCents } from "@/lib/utils/money";
import { LeaseDialog } from "@/components/features/leases/LeaseDialog";
import { LeaseStatusBadge } from "@/components/features/leases/LeaseStatusBadge";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/** "Alex Marlow + 1" — enough of the occupant list for a row. */
function occupantSummary(lease: LeaseWithTenants): string {
  const names = lease.lease_tenants.map((tenant) => tenant.display_name);
  if (names.length === 0) return "No occupants recorded";
  if (names.length === 1) return names[0];
  return `${names[0]} + ${names.length - 1}`;
}

/**
 * Leases (T032, FR-009/FR-010) — grouped per unit so an empty unit is as
 * visible as a rented one. Rental mode only; a home property has no units to
 * lease, so it bounces to the overview.
 */
export default async function PropertyLeasesPage({
  params,
  searchParams,
}: {
  params: Promise<{ propertyId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ propertyId }, query] = await Promise.all([params, searchParams]);
  const error = typeof query.error === "string" ? query.error : undefined;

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

  const groups = await listLeasesByUnit(propertyId);
  const units = groups.map((group) => group.unit);
  const leaseCount = groups.reduce((total, group) => total + group.leases.length, 0);

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">Leases</p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      {error ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {units.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Add a unit first</CardTitle>
            <CardDescription>
              Every lease belongs to a unit. Create one on the Units tab — even
              a single-family rental counts as one unit — and leases open up.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              render={<Link href={`/properties/${propertyId}/units`} />}
            >
              Go to units
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {leaseCount === 0
                ? "No leases recorded yet."
                : `${leaseCount} lease${leaseCount === 1 ? "" : "s"} across ${units.length} unit${units.length === 1 ? "" : "s"}.`}
            </p>
            <LeaseDialog propertyId={propertyId} units={units} />
          </div>

          <div className="grid gap-4">
            {groups.map(({ unit, leases }) => (
              <Card key={unit.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="grid gap-1.5">
                      <CardTitle>{unit.name}</CardTitle>
                      <CardDescription>
                        {leases.length === 0
                          ? "No lease on file"
                          : `${leases.length} lease${leases.length === 1 ? "" : "s"} on file`}
                      </CardDescription>
                    </div>
                    <LeaseDialog
                      propertyId={propertyId}
                      units={units}
                      defaultUnitId={unit.id}
                      trigger={
                        <Button variant="outline" size="sm">
                          New lease
                        </Button>
                      }
                    />
                  </div>
                </CardHeader>
                <CardContent>
                  {leases.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
                      Vacant — record a lease when this unit is let.
                    </p>
                  ) : (
                    <ul className="grid gap-2">
                      {leases.map((lease) => (
                        <li key={lease.id}>
                          <Link
                            href={`/properties/${propertyId}/leases/${lease.id}`}
                            className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border px-3 py-2.5 transition-colors hover:border-cedar/40 hover:bg-cedar/5"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="flex items-center gap-2 text-sm font-medium">
                                {formatIsoDate(lease.start_date)} –{" "}
                                {formatIsoDate(lease.end_date)}
                                <LeaseStatusBadge status={lease.status} />
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {occupantSummary(lease)}
                              </p>
                            </div>
                            <p className="text-sm tabular-nums">
                              {formatCents(lease.rent_amount_cents)}
                              <span className="text-muted-foreground">/mo</span>
                            </p>
                            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
