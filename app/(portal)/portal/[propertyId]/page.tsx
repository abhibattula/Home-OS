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
 * Portal overview (T022): the member's scoped view — property, their role,
 * their unit (once units exist, US2), and placeholder cards for the modules
 * that arrive in US2/US4.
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

  const cards = [
    {
      icon: Wrench,
      title: "Maintenance",
      description:
        membership.role === "contractor"
          ? "Jobs assigned to you will appear here (US4)."
          : "Report an issue with photos and track it here (US4).",
    },
    {
      icon: FileText,
      title: "Lease & documents",
      description:
        membership.role === "tenant"
          ? "Your lease and shared documents will appear here (US2)."
          : "Documents shared with you will appear here (US2).",
    },
    {
      icon: MessageSquare,
      title: "Messages",
      description: "Chat with the property manager, live (US4).",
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
        {membership.role === "tenant" && membership.unit_id ? (
          <p className="text-sm text-muted-foreground">
            Your unit&apos;s details arrive with the structure milestone (US2).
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
