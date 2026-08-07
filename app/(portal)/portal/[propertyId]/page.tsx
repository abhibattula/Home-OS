import { redirect } from "next/navigation";
import { FileText, MessageSquare, Wrench } from "lucide-react";

import { getMembershipForProperty } from "@/lib/db/memberships";
import { formatAddress, roleLabel } from "@/lib/utils/format";
import { createClient } from "@/lib/supabase/server";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Portal overview (T022/T038): the member's scoped view — property, their
 * role, their unit, and cards for the modules they can reach. Maintenance and
 * messaging arrive in US4.
 */
export default async function PortalOverviewPage({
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

  const address = formatAddress(membership.property);

  // A tenant is pinned to one unit — name it so the portal feels like theirs.
  const { data: unit } = membership.unit_id
    ? await supabase
        .from("units")
        .select("name")
        .eq("id", membership.unit_id)
        .maybeSingle()
    : { data: null };
  const unitName = unit?.name ?? null;

  const cards = [
    {
      icon: Wrench,
      title: "Maintenance",
      description:
        membership.role === "contractor"
          ? "Jobs assigned to you appear on the Maintenance tab."
          : "Report an issue with photos and follow it on the Maintenance tab.",
    },
    {
      icon: FileText,
      title: "Lease & documents",
      description:
        membership.role === "tenant"
          ? "Your lease terms, key dates, and who's on it — see the Lease tab."
          : "Documents shared with you will appear here (US2).",
    },
    {
      icon: MessageSquare,
      title: "Messages",
      description:
        "Chat with whoever looks after this property — messages arrive live.",
    },
  ];

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          Welcome
        </h1>
        <p className="text-sm text-muted-foreground">
          You&apos;re a {roleLabel(membership.role).toLowerCase()} at{" "}
          <span className="font-medium text-foreground">
            {membership.property.name}
          </span>
          {address ? ` — ${address}` : ""}.
        </p>
        {membership.role === "tenant" && unitName ? (
          <p className="text-sm text-muted-foreground">
            Your unit is{" "}
            <span className="font-medium text-foreground">{unitName}</span>.
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {cards.map(({ icon: Icon, title, description }) => (
          <Card key={title}>
            <CardHeader>
              <Icon className="size-5 text-cedar" />
              <CardTitle>{title}</CardTitle>
              <CardDescription>{description}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
    </div>
  );
}
