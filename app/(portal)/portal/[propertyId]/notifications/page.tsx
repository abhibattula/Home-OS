import { redirect } from "next/navigation";

import { listNotifications } from "@/lib/db/inbox";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { NotificationInbox } from "@/components/features/notifications/NotificationInbox";
import { LiveRefresh } from "@/components/features/shared/LiveRefresh";

/**
 * The portal's notification view.
 *
 * Tenants, family members and contractors receive notifications like anyone
 * else — rent coming due, a lease ninety days out — and the `link_path` on
 * those rows already points at portal routes. Until this page existed those
 * reminders arrived by email and push but had nowhere to be read in the app,
 * because `/notifications` lives in the dashboard shell, which bounces anyone
 * holding only a portal role.
 *
 * No property filter: `notifications` is `user_id = auth.uid()` for every verb
 * (0008), so this is the same inbox the dashboard renders, reached from the
 * shell this person is actually allowed into. The membership guard in the
 * portal layout above has already established they belong here.
 */
export default async function PortalNotificationsPage() {
  if (!isSupabaseConfigured()) redirect("/login");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const notifications = await listNotifications();

  return (
    <>
      <LiveRefresh channel="portal-notifications" table="notifications" />
      <NotificationInbox
        notifications={notifications}
        heading="Alerts"
        emptyBody="Rent reminders, lease dates and updates on anything you have reported will appear here."
      />
    </>
  );
}
