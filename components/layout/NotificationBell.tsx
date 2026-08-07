"use client";
/**
 * Unread bell (T055) — the count of messages waiting for you, anywhere.
 *
 * The number is never held in client state: it is rendered by the server (one
 * `unreadTotal()` per shell render) and this component's only job is to know
 * when it has gone stale. A `postgres_changes` INSERT subscription on
 * `messages` is the trigger — RLS scopes the stream to threads the reader is
 * seated in, so an event means "something arrived that concerns you" — and the
 * response is a router refresh, which re-runs the count on the server.
 *
 * Deriving rather than incrementing is what keeps the bell honest: opening a
 * thread stamps `last_read_at` and the same refresh clears the badge, with no
 * second copy of the arithmetic to disagree with the first.
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";

import { createClient } from "@/lib/supabase/client";

/** How often to re-check when Realtime is not connected. */
const POLL_MS = 45_000;

function configured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function NotificationBell({
  unread,
  href,
}: {
  unread: number;
  /** Where the bell goes — /messages, or the portal's own messages tab. */
  href: string;
}) {
  const router = useRouter();
  const liveRef = React.useRef(false);

  React.useEffect(() => {
    if (!configured()) return;

    const supabase = createClient();
    let cancelled = false;

    const channel = supabase
      .channel("unread-messages")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        () => {
          if (!cancelled) router.refresh();
        },
      )
      .subscribe((state) => {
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
  }, [router]);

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
      {unread > 0 ? (
        <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-cedar px-1 text-[10px] leading-4 font-medium text-plaster tabular-nums">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
