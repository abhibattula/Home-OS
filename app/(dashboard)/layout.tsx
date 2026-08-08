import Link from "next/link";
import { redirect } from "next/navigation";

import {
  recentNotifications,
  unreadNotificationCount,
} from "@/lib/db/inbox";
import {
  getActiveMemberships,
  managedMemberships,
  portalMemberships,
} from "@/lib/db/memberships";
import { unreadTotal } from "@/lib/db/messages";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { formatRelativeTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { DemoBanner } from "@/components/layout/DemoBanner";
import { InstallPrompt } from "@/components/layout/InstallPrompt";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { UserMenu } from "@/components/layout/UserMenu";

/**
 * Dashboard shell + guard (T021, FR-006): server-side auth check, one
 * membership load, and the portal redirect for users with no owner|manager
 * membership. Renders sidebar (desktop) + bottom tab bar (mobile).
 */
export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (!isSupabaseConfigured()) {
    redirect("/login");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  const memberships = await getActiveMemberships(supabase, user.id);
  const managed = managedMemberships(memberships);
  const portal = portalMemberships(memberships);

  // Portal-only people never see the management shell (FR-006). Users with no
  // memberships at all stay here and get the empty-state dashboard.
  if (managed.length === 0 && portal.length > 0) {
    redirect(`/portal/${portal[0].property.id}`);
  }

  const [{ data: profile }, unread, unreadNotifications, recent] =
    await Promise.all([
      supabase
        .from("profiles")
        // is_demo comes along for the ride rather than costing a second query;
        // the profile row (not the JWT claim) is what decides the banner.
        .select("full_name, email, is_demo")
        .eq("id", user.id)
        .maybeSingle(),
      unreadTotal(),
      unreadNotificationCount(),
      recentNotifications(),
    ]);

  const properties = managed.map((m) => ({
    id: m.property.id,
    name: m.property.name,
    mode: m.property.mode,
  }));

  // Relative times are formatted here, on the server: computed during
  // hydration they would disagree with what was rendered.
  const bellNotifications = {
    unread: unreadNotifications,
    recent: recent.map((notification) => ({
      id: notification.id,
      type: notification.type,
      title: notification.title,
      body: notification.body,
      linkPath: notification.link_path,
      unread: notification.read_at === null,
      when: formatRelativeTime(notification.created_at),
    })),
  };

  const isDemo = profile?.is_demo === true;

  return (
    <div className="min-h-screen bg-plaster">
      <AppSidebar properties={properties} />

      <div className="md:pl-60">
        {isDemo ? <DemoBanner /> : null}
        <header
          className={cn(
            "sticky z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/90 px-4 backdrop-blur md:justify-end md:px-8",
            // The banner is sticky too, so the header parks underneath it.
            isDemo ? "top-8" : "top-0",
          )}
        >
          <Link
            href="/dashboard"
            className="font-heading text-lg font-semibold tracking-tight md:hidden"
          >
            Home<span className="text-cedar">OS</span>
          </Link>
          <div className="flex items-center gap-1">
            <NotificationBell
              unread={unread}
              href="/messages"
              notifications={bellNotifications}
            />
            <UserMenu
              name={profile?.full_name ?? null}
              email={profile?.email ?? user.email ?? null}
            />
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 py-6 pb-24 md:px-8 md:py-8">
          <InstallPrompt />
          {children}
        </main>
      </div>

      <BottomTabBar />
    </div>
  );
}
