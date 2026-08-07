"use client";
/**
 * "Re-run the server render when this table changes" (T062).
 *
 * The pattern is the one ExtractionStatus and NotificationBell already use, in
 * a component with no UI of its own: subscribe to `postgres_changes`, and on an
 * event call `router.refresh()` so the *server* re-reads and re-renders. Never
 * mutate a local copy — deriving from the server is what keeps a count and the
 * list it counts from disagreeing.
 *
 * RLS applies to the replicated row exactly as it does to a SELECT, so a
 * subscriber is only ever woken by something they could have read anyway.
 *
 * Realtime is a nice-to-have, never a requirement: the interval runs alongside
 * and only does anything while the socket is not connected, so a blocked
 * WebSocket costs latency rather than a page that never updates.
 */
import * as React from "react";
import { useRouter } from "next/navigation";

import { createClient } from "@/lib/supabase/client";

/** How often to re-check when Realtime is not connected. */
const POLL_MS = 45_000;

export function LiveRefresh({
  channel,
  table,
  event = "*",
}: {
  /** Unique per subscriber — two components sharing a name share a socket. */
  channel: string;
  table: string;
  event?: "INSERT" | "UPDATE" | "DELETE" | "*";
}) {
  const router = useRouter();
  const liveRef = React.useRef(false);

  React.useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return;

    const supabase = createClient();
    let cancelled = false;

    const subscription = supabase
      .channel(channel)
      .on(
        "postgres_changes",
        { event, schema: "public", table },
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
      void supabase.removeChannel(subscription);
    };
  }, [channel, event, router, table]);

  return null;
}
