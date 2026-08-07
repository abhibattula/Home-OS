import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Plus, Wrench } from "lucide-react";

import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { createClient } from "@/lib/supabase/server";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Property maintenance landing (T053). Reporting works from here today; the
 * filtered list, the triage card, assignment and the status stepper are T054,
 * and the thread is T055.
 */
export default async function PropertyMaintenancePage({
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

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        <p className="text-sm text-muted-foreground">Maintenance</p>
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      <Card className="items-center py-12 text-center">
        <CardHeader className="items-center">
          <Wrench className="mx-auto size-8 text-muted-foreground" />
          <CardTitle>Nothing to show here yet</CardTitle>
          <CardDescription className="max-w-sm">
            Requests filed by your tenants land here, each with a first read
            from HomeOS and somewhere to talk it through. You can log one
            yourself for work you have spotted.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            render={<Link href={`/properties/${propertyId}/maintenance/new`} />}
          >
            <Plus data-icon="inline-start" />
            Log a request
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
