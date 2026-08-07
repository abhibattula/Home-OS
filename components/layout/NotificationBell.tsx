"use client";
/**
 * The bell (T055, extended for T062) — what is waiting for you, anywhere.
 *
 * NO COUNT IS EVER HELD IN CLIENT STATE. Both numbers are rendered by the
 * server (one `unreadTotal()` and one `unreadNotificationCount()` per shell
 * render) and this component's only job is to know when they have gone stale: a
 * `postgres_changes` INSERT subscription is the trigger — RLS scopes the stream
 * to rows the reader could have read anyway — and the response is a router
 * refresh, which re-runs the counts on the server. Deriving rather than
 * incrementing is what keeps the badge honest: opening a thread stamps
 * `last_read_at`, marking a notification read stamps `read_at`, and the same
 * refresh clears the badge with no second copy of the arithmetic to disagree.
 *
 * TWO SHAPES, ONE COMPONENT:
 *
 *   * **Portal** (no `notifications` prop) — a plain link to the messages tab,
 *     exactly as before. Portal members have no notification centre to send
 *     them to: `/notifications` lives in the dashboard shell, which redirects
 *     anyone without an owner|manager membership straight back out.
 *   * **Dashboard** — a dropdown listing the newest few notifications, with
 *     unread messages named separately underneath.
 *
 * The two counts are added for the badge and never merged in the wording.
 * Nothing is double-counted: a message is not a notification (there is no
 * message type in NOTIFICATION_TYPES), so the two sets are disjoint by
 * construction.
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, MessageSquare } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { notificationMeta } from "@/components/features/notifications/meta";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** How often to re-check when Realtime is not connected. */
const POLL_MS = 45_000;

/**
 * One row of the dropdown. Pre-formatted by the server on purpose: a relative
 * time computed during hydration would disagree with the one that was rendered.
 */
export interface BellNotification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  linkPath: string | null;
  unread: boolean;
  /** "4h ago" — already in words. */
  when: string;
}

export interface BellNotifications {
  unread: number;
  recent: BellNotification[];
}

function configured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
}

function badgeLabel(messages: number, alerts: number): string {
  const parts: string[] = [];
  if (alerts > 0) {
    parts.push(`${alerts} unread notification${alerts === 1 ? "" : "s"}`);
  }
  if (messages > 0) {
    parts.push(`${messages} unread message${messages === 1 ? "" : "s"}`);
  }
  return parts.join(", ");
}

export function NotificationBell({
  unread,
  href,
  notifications,
}: {
  /** Unread messages, everywhere. */
  unread: number;
  /** Where messages live — /messages, or the portal's own messages tab. */
  href: string;
  /** Present in the dashboard shell only; absent turns the bell into a link. */
  notifications?: BellNotifications;
}) {
  const router = useRouter();
  const liveRef = React.useRef(false);
  const watchNotifications = notifications !== undefined;

  React.useEffect(() => {
    if (!configured()) return;

    const supabase = createClient();
    let cancelled = false;

    const refresh = () => {
      if (!cancelled) router.refresh();
    };

    let channel = supabase
      .channel("unread-bell")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        refresh,
      );

    if (watchNotifications) {
      channel = channel.on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications" },
        refresh,
      );
    }

    channel.subscribe((state) => {
      if (!cancelled) liveRef.current = state === "SUBSCRIBED";
    });

    const timer = window.setInterval(() => {
      if (!cancelled && !liveRef.current) router.refresh();
    }, POLL_MS);

    return () => {
      cancelled = true;
      liveRef.current = false;
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [router, watchNotifications]);

  // ------------------------------------------------------------------ portal
  if (!notifications) {
    const label =
      unread === 0
        ? "Messages"
        : `Messages — ${unread} unread message${unread === 1 ? "" : "s"}`;

    return (
      <Link
        href={href}
        aria-label={label}
        data-testid="unread-bell"
        className="relative grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Bell className="size-4" />
        <Badge count={unread} />
      </Link>
    );
  }

  // --------------------------------------------------------------- dashboard
  const total = unread + notifications.unread;
  const label = total === 0 ? "Notifications" : `Notifications — ${badgeLabel(unread, notifications.unread)}`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={label}
            data-testid="notification-bell"
            className="relative grid size-8 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Bell className="size-4" />
            <Badge count={total} />
          </button>
        }
      />
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">Notifications</span>
            {notifications.unread > 0 ? (
              <span className="text-xs font-normal text-cedar">
                {notifications.unread} unread
              </span>
            ) : null}
          </div>
        </DropdownMenuLabel>

        {notifications.recent.length === 0 ? (
          <p className="px-1.5 py-3 text-xs text-muted-foreground">
            Nothing yet. Reminders about rent, leases, warranties and upkeep
            arrive here.
          </p>
        ) : (
          <ul className="grid gap-0.5 py-0.5">
            {notifications.recent.map((notification) => {
              const meta = notificationMeta(notification.type);
              return (
                <li key={notification.id}>
                  <Link
                    href={notification.linkPath ?? "/notifications"}
                    className="flex items-start gap-2 rounded-md px-1.5 py-1.5 transition-colors hover:bg-accent"
                  >
                    <span
                      className="mt-1.5 size-1.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: notification.unread
                          ? meta.color
                          : "transparent",
                      }}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate text-sm",
                          notification.unread
                            ? "font-medium text-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        {notification.title}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {meta.label} · {notification.when}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        <DropdownMenuSeparator />

        <Link
          href={href}
          data-testid="bell-messages-link"
          aria-label={
            unread === 0
              ? "Messages"
              : `Messages — ${unread} unread message${unread === 1 ? "" : "s"}`
          }
          className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-sm transition-colors hover:bg-accent"
        >
          <MessageSquare className="size-4 text-muted-foreground" />
          <span className="flex-1">Messages</span>
          {unread > 0 ? (
            <span className="rounded-full bg-cedar px-1.5 text-[10px] leading-4 font-medium text-plaster tabular-nums">
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </Link>

        <Link
          href="/notifications"
          className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-sm transition-colors hover:bg-accent"
        >
          <Bell className="size-4 text-muted-foreground" />
          <span className="flex-1">See all notifications</span>
        </Link>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-cedar px-1 text-[10px] leading-4 font-medium text-plaster tabular-nums">
      {count > 99 ? "99+" : count}
    </span>
  );
}
