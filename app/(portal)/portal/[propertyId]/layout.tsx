import { redirect } from "next/navigation";

import {
  getActiveMemberships,
  getMembershipForProperty,
  managedMemberships,
  resolvePostAuthDestination,
} from "@/lib/db/memberships";
import { unreadTotal } from "@/lib/db/messages";
import { roleLabel } from "@/lib/utils/format";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { DemoBanner } from "@/components/layout/DemoBanner";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { PortalNav } from "@/components/layout/PortalNav";
import { UserMenu } from "@/components/layout/UserMenu";
import { Badge } from "@/components/ui/badge";

/**
 * Portal shell + guard (T022, FR-006): the caller must hold an ACTIVE
 * membership in THIS property, or they are sent where they belong. RLS would
 * already return nothing — this guard just makes the UX honest.
 */
export default async function PortalLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ propertyId: string }>;
}>) {
  if (!isSupabaseConfigured()) {
    redirect("/login");
  }

  const { propertyId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  const membership = await getMembershipForProperty(supabase, user.id, propertyId);
  if (!membership) {
    // Not a member here: managers land on the dashboard, portal members on
    // their own property's portal, everyone else on the empty dashboard.
    const memberships = await getActiveMemberships(supabase, user.id);
    redirect(resolvePostAuthDestination(memberships));
  }
  if (managedMemberships([membership]).length > 0) {
    // Owners/managers of this property use the full management view.
    redirect(`/properties/${propertyId}`);
  }

  const [{ data: profile }, unread] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, email, is_demo")
      .eq("id", user.id)
      .maybeSingle(),
    unreadTotal(),
  ]);

  const isDemo = profile?.is_demo === true;

  return (
    <div className="min-h-screen bg-plaster">
      {isDemo ? <DemoBanner /> : null}
      <header
        className={cn(
          "sticky z-30 border-b border-border bg-background/90 backdrop-blur",
          isDemo ? "top-8" : "top-0",
        )}
      >
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between gap-3 px-4">
          <div className="min-w-0">
            <p className="truncate font-heading text-base font-semibold tracking-tight">
              {membership.property.name}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{roleLabel(membership.role)}</Badge>
            <NotificationBell
              unread={unread}
              href={`/portal/${propertyId}/messages`}
            />
            <UserMenu
              name={profile?.full_name ?? null}
              email={profile?.email ?? user.email ?? null}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 py-6 pb-24">
        {children}
      </main>

      <PortalNav propertyId={propertyId} />
    </div>
  );
}
