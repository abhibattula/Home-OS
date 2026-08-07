import { notFound, redirect } from "next/navigation";
import { MapPin } from "lucide-react";

import { listAppliances } from "@/lib/db/appliances";
import { listDocuments } from "@/lib/db/documents";
import { getExpenseReport } from "@/lib/db/expenses";
import { countOpenMaintenanceRequests } from "@/lib/db/maintenance";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import { listPropertyMembers } from "@/lib/db/members";
import { listRooms, listUnits } from "@/lib/db/structure";
import { formatAddress, initials, roleLabel } from "@/lib/utils/format";
import { formatCents } from "@/lib/utils/money";
import { resolveReportRange } from "@/lib/utils/reports";
import { applianceAge } from "@/lib/validators/appliance";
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

// Property overview (T020/T031): address, mode badge, tab nav, member summary,
// and the structure counts. The remaining stats fill in as US2–US5 land;
// markup stays clean for the /impeccable restyle.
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
  const rental = property.mode === "rental";
  const yearToDate = resolveReportRange({ period: "ytd" });
  const [
    members,
    structure,
    activeLeases,
    appliances,
    documents,
    money,
    openRequests,
  ] = await Promise.all([
    listPropertyMembers(supabase, propertyId),
    rental ? listUnits(propertyId) : listRooms(propertyId),
    rental
      ? supabase
          .from("leases")
          .select("id", { count: "exact", head: true })
          .eq("property_id", propertyId)
          .eq("status", "active")
      : Promise.resolve({ count: 0 }),
    listAppliances(propertyId),
    listDocuments(propertyId),
    getExpenseReport(propertyId, yearToDate),
    countOpenMaintenanceRequests(propertyId),
  ]);
  const address = formatAddress(property);

  const pastExpected = appliances.filter(
    (appliance) => applianceAge(appliance)?.pastExpected,
  ).length;
  const sharedDocuments = documents.filter(
    (document) => document.shared_with_tenants,
  ).length;
  const net = money.summary.net_cents;

  const stats = [
    {
      label: rental ? "Units" : "Rooms",
      value: String(structure.length),
      hint: rental
        ? `${activeLeases.count ?? 0} with an active lease`
        : "Manage on the Rooms tab",
    },
    {
      label: "Appliances",
      value: String(appliances.length),
      hint:
        appliances.length === 0
          ? "Nothing in the inventory yet"
          : pastExpected > 0
            ? `${pastExpected} past expected life`
            : "All within expected life",
    },
    {
      label: "Documents",
      value: String(documents.length),
      hint:
        documents.length === 0
          ? "The vault is empty"
          : `${sharedDocuments} shared with members`,
    },
    {
      label: "Transactions",
      value: String(money.summary.count),
      hint:
        money.summary.count === 0
          ? "Nothing recorded this year"
          : `Net ${net < 0 ? "−" : "+"}${formatCents(Math.abs(net))} year to date`,
    },
    { label: "Members", value: String(members.length), hint: "Manage in Settings" },
    {
      label: "Open items",
      value: String(openRequests),
      hint:
        openRequests === 0
          ? "No maintenance outstanding"
          : "Maintenance requests still to close",
    },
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
