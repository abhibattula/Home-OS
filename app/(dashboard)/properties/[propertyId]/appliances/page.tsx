import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronRight, CircleAlert, Wrench } from "lucide-react";

import { listAppliances } from "@/lib/db/appliances";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { listRooms, listUnits } from "@/lib/db/structure";
import { createClient } from "@/lib/supabase/server";
import { todayIso } from "@/lib/utils/dates";
import { formatIsoDate } from "@/lib/utils/format";
import { applianceAge, warrantyStatus } from "@/lib/validators/appliance";
import {
  LifespanBadge,
  WarrantyBadge,
} from "@/components/features/appliances/ApplianceBadges";
import { ApplianceDialog } from "@/components/features/appliances/ApplianceDialog";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Appliance inventory (T033, FR-011) — the boiler, the roof, the dishwasher.
 *
 * Every card answers the two questions that matter before something breaks:
 * how old is it against what it was expected to last, and is anything still
 * covering it. Anything past its expected life sorts to the top and says so in
 * red, because that is the whole point of keeping the list.
 */
export default async function PropertyAppliancesPage({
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
  const rental = property.mode === "rental";
  const [appliances, rooms, units] = await Promise.all([
    listAppliances(propertyId),
    rental ? Promise.resolve([]) : listRooms(propertyId),
    rental ? listUnits(propertyId) : Promise.resolve([]),
  ]);

  const today = todayIso();
  const rows = appliances
    .map((appliance) => ({
      appliance,
      age: applianceAge(appliance, today),
      warranty: warrantyStatus(appliance.warranties, today),
    }))
    // Anything overdue for replacement leads; the rest keep their name order.
    .sort((a, b) => {
      const aPast = a.age?.pastExpected ? 1 : 0;
      const bPast = b.age?.pastExpected ? 1 : 0;
      if (aPast !== bPast) return bPast - aPast;
      return a.appliance.name.localeCompare(b.appliance.name);
    });

  const pastExpected = rows.filter((row) => row.age?.pastExpected).length;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">Appliances</p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      {error ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {pastExpected > 0 ? (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertDescription>
            {pastExpected === 1
              ? "One appliance is past its expected life. Budget for it before it decides for you."
              : `${pastExpected} appliances are past their expected life. Budget for them before they decide for you.`}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {appliances.length === 0
            ? "Nothing in the inventory yet."
            : `${appliances.length} appliance${appliances.length === 1 ? "" : "s"} on file.`}
        </p>
        <ApplianceDialog
          propertyId={propertyId}
          mode={property.mode}
          rooms={rooms}
          units={units}
        />
      </div>

      {appliances.length === 0 ? (
        <Card className="items-center py-12 text-center">
          <CardHeader className="items-center">
            <Wrench className="mx-auto size-8 text-muted-foreground" />
            <CardTitle>Start with what would hurt to replace</CardTitle>
            <CardDescription className="max-w-sm">
              The furnace, the water heater, the roof. Record when it was bought
              and how long it should last, and HomeOS will tell you when its
              time is nearly up.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ApplianceDialog
              propertyId={propertyId}
              mode={property.mode}
              rooms={rooms}
              units={units}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {rows.map(({ appliance, age, warranty }) => {
            const place = appliance.unit?.name ?? appliance.room?.name ?? null;
            const spec = [appliance.brand, appliance.model_number]
              .filter(Boolean)
              .join(" ");
            return (
              <Card
                key={appliance.id}
                className={age?.pastExpected ? "border-destructive/40" : undefined}
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid min-w-0 gap-1.5">
                      <CardTitle className="truncate">
                        <Link
                          href={`/properties/${propertyId}/appliances/${appliance.id}`}
                          className="transition-colors hover:text-cedar"
                        >
                          {appliance.name}
                        </Link>
                      </CardTitle>
                      <CardDescription className="truncate">
                        {[spec || null, place].filter(Boolean).join(" · ") ||
                          "No details recorded"}
                      </CardDescription>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </div>
                </CardHeader>
                <CardContent className="grid gap-3">
                  <div className="flex flex-wrap gap-2">
                    <LifespanBadge age={age} />
                    <WarrantyBadge status={warranty} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {appliance.purchase_date
                      ? `Bought ${formatIsoDate(appliance.purchase_date)}`
                      : "No purchase date recorded"}
                    {appliance.expected_lifespan_years
                      ? ` · expected to last ${appliance.expected_lifespan_years} years`
                      : ""}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
