import { notFound, redirect } from "next/navigation";
import { MapPin } from "lucide-react";

import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { listPropertyMembers } from "@/lib/db/members";
import { formatAddress, initials, roleLabel } from "@/lib/utils/format";
import { createClient } from "@/lib/supabase/server";
import { PropertyModeBadge } from "@/components/features/properties/PropertyModeBadge";
import { PropertyTabs } from "@/components/features/properties/PropertyTabs";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

// Property overview (T020): address, mode badge, tab nav, member summary,
// placeholder stats. Real modules land in US2–US5; markup stays clean for the
// /impeccable restyle.
export default async function PropertyOverviewPage({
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
    // Portal roles never see the management view of this property.
    redirect(`/portal/${propertyId}`);
  }

  const property = membership.property;
  const members = await listPropertyMembers(supabase, propertyId);
  const address = formatAddress(property);

  const stats = [
    { label: "Open items", value: "0", hint: "Maintenance arrives in US4" },
    { label: "Documents", value: "0", hint: "Vault arrives in US2" },
    {
      label: property.mode === "rental" ? "Units" : "Rooms",
      value: "0",
      hint: "Structure arrives in US2",
    },
    { label: "Members", value: String(members.length), hint: "Manage in Settings" },
  ];

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {property.name}
          </h1>
          <PropertyModeBadge mode={property.mode} />
        </div>
        {address ? (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <MapPin className="size-3.5" />
            {address}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            No address yet — add one in Settings.
          </p>
        )}
      </div>

      <PropertyTabs propertyId={propertyId} mode={property.mode} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader>
              <CardDescription>{stat.label}</CardDescription>
              <CardTitle className="font-heading text-3xl">{stat.value}</CardTitle>
              <CardDescription className="text-xs">{stat.hint}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>People</CardTitle>
          <CardDescription>
            Everyone with access to {property.name}. Invite and manage in
            Settings.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {members.map((member) => (
            <div key={member.id} className="flex items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-cedar/10 text-xs font-medium text-cedar">
                {initials(member.profile?.full_name ?? member.profile?.email)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {member.profile?.full_name ??
                    member.profile?.email ??
                    "Unknown member"}
                </p>
                {member.profile?.full_name && member.profile?.email ? (
                  <p className="truncate text-xs text-muted-foreground">
                    {member.profile.email}
                  </p>
                ) : null}
              </div>
              <Badge variant="secondary">{roleLabel(member.role)}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
