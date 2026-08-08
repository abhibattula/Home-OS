import Link from "next/link";
import { BellOff, CheckCheck, ChevronRight } from "lucide-react";

import { markAllNotificationsRead, markNotificationRead } from "@/lib/db/inbox";
import { cn } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/utils/format";
import { notificationMeta } from "@/components/features/notifications/meta";
import { Button } from "@/components/ui/button";

/**
 * The notification inbox, shared by the dashboard centre and the portal.
 *
 * `notifications` is strictly `user_id = auth.uid()` for every verb (0008) —
 * there is no shared property path and no owner override — so this component
 * needs no filter and no property scoping. An inbox belongs to one person, and
 * the policy is what says so. That is precisely why the portal can render the
 * same list: a tenant reading their own rent reminder is the same query as an
 * owner reading theirs.
 *
 * Read state is the only thing an end user may change, and the guard trigger
 * narrows a self-UPDATE to exactly that column. Both controls are plain
 * `<form action>` submits, so the inbox works with JavaScript switched off.
 */
export type InboxNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link_path: string | null;
  read_at: string | null;
  created_at: string;
};

export function NotificationInbox({
  notifications,
  heading,
  emptyBody,
}: {
  notifications: InboxNotification[];
  heading: string;
  emptyBody: string;
}) {
  const unread = notifications.filter(
    (notification) => notification.read_at === null,
  ).length;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">
            {heading}
          </h1>
          <p className="text-sm text-muted-foreground">
            {notifications.length === 0
              ? "Reminders about rent, leases, warranties and upkeep land here."
              : unread === 0
                ? "Everything here has been read."
                : `${unread} unread of ${notifications.length}.`}
          </p>
        </div>

        {unread > 0 ? (
          <form action={markAllNotificationsRead}>
            <Button type="submit" variant="outline" size="sm">
              <CheckCheck data-icon="inline-start" />
              Mark all read
            </Button>
          </form>
        ) : null}
      </div>

      {notifications.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-12 text-center">
          <BellOff className="mx-auto size-7 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">Nothing yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
            {emptyBody}
          </p>
        </div>
      ) : (
        <ul className="grid gap-1.5">
          {notifications.map((notification) => {
            const meta = notificationMeta(notification.type);
            const Icon = meta.icon;
            const isUnread = notification.read_at === null;

            return (
              <li
                key={notification.id}
                className={cn(
                  "flex flex-wrap items-start gap-x-3 gap-y-2 rounded-lg border px-3 py-3 transition-colors",
                  isUnread
                    ? "border-border border-l-[3px] bg-background"
                    : "border-border bg-muted/30",
                )}
                style={isUnread ? { borderLeftColor: meta.color } : undefined}
              >
                <span
                  className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg"
                  style={{
                    backgroundColor: `color-mix(in oklch, ${meta.color} 14%, transparent)`,
                    color: meta.color,
                  }}
                >
                  <Icon className="size-3.5" aria-hidden />
                </span>

                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "text-sm",
                      isUnread
                        ? "font-semibold text-foreground"
                        : "font-medium text-muted-foreground",
                    )}
                  >
                    {notification.title}
                    {isUnread ? <span className="sr-only"> (unread)</span> : null}
                  </p>
                  {notification.body ? (
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {notification.body}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {meta.label} · {formatRelativeTime(notification.created_at)}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {isUnread ? (
                    <form action={markNotificationRead}>
                      <input type="hidden" name="id" value={notification.id} />
                      <Button type="submit" variant="ghost" size="sm">
                        Mark read
                      </Button>
                    </form>
                  ) : null}
                  {notification.link_path ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      render={<Link href={notification.link_path} />}
                    >
                      <ChevronRight />
                      <span className="sr-only">Open {notification.title}</span>
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
