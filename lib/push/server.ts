/**
 * Web Push delivery (T063) — the server half.
 *
 * This is a *mirror*, never the notification itself: the row in
 * `notifications` has already landed by the time anything here runs
 * (contracts/api-routes.md §Notification fan-out), so every failure below is
 * swallowed. A push service that is down, a browser that has been uninstalled,
 * VAPID keys that were never configured — none of them may cost a user their
 * in-app notification (FR-027, Constitution P3/P4).
 *
 * WITHOUT KEYS IT DOES NOTHING, SILENTLY. `VAPID_PUBLIC_KEY` and
 * `VAPID_PRIVATE_KEY` are absent in local development and in the portfolio
 * deployment's default configuration; `isPushConfigured()` is checked before
 * anything is imported into the hot path, and the whole feature is simply off.
 *
 * PRUNING IS NOT OPTIONAL. A push endpoint dies when the browser profile is
 * deleted, the app is uninstalled, or the subscription is rotated; the push
 * service then answers 404 or 410 forever. Left in the table those rows are
 * paid for on every single send — one HTTPS round trip each, per user, per
 * notification — so a dead endpoint is deleted the first time it says so.
 * That is the one write this module makes.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import webpush from "web-push";

import type { Database } from "@/lib/db";
import { chunk, unique } from "@/lib/utils/collections";

type PushClient = SupabaseClient<Database>;

/** What the service worker in public/sw.js expects to receive. */
export interface PushPayload {
  title: string;
  body?: string | null;
  /** In-app path to open when the banner is clicked (`notifications.link_path`). */
  url?: string | null;
  /**
   * Collapses repeats on the device: two banners with the same tag replace one
   * another rather than stacking. The notification id is a good tag.
   */
  tag?: string | null;
}

export interface PushDelivery {
  userId: string;
  payload: PushPayload;
}

/** True when both halves of the VAPID key pair are present. */
export function isPushConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

/** The key the browser needs to subscribe; null when push is switched off. */
export function pushPublicKey(): string | null {
  return isPushConfigured() ? (process.env.VAPID_PUBLIC_KEY ?? null) : null;
}

/**
 * The `sub` claim in the signed JWT — a way for a push service to contact
 * whoever is sending. A mailto: or an https: URL, per RFC 8292.
 */
function vapidSubject(): string {
  return process.env.VAPID_SUBJECT ?? "mailto:notifications@homeos.app";
}

let configured = false;

function configure(): boolean {
  if (!isPushConfigured()) return false;
  if (configured) return true;
  try {
    webpush.setVapidDetails(
      vapidSubject(),
      process.env.VAPID_PUBLIC_KEY!,
      process.env.VAPID_PRIVATE_KEY!,
    );
    configured = true;
    return true;
  } catch {
    // Malformed keys: the same answer as no keys at all.
    return false;
  }
}

/** HTTP statuses that mean "this endpoint will never work again". */
const GONE = new Set([404, 410]);

interface StoredSubscription {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * Push one payload to every device each user has registered.
 *
 * Returns how many pushes the services accepted — a number for the cron's log,
 * not something a caller is expected to react to.
 *
 * WHICH CLIENT, AND WHY IT MATTERS: `push_subscriptions` is `user_id =
 * auth.uid()` for every verb (0008), so a caller acting for a signed-in user
 * can only ever read their own devices. In practice that means the mirror does
 * real work when it is driven by the daily cron (service role) and quietly does
 * nothing when it is driven by a user's own request — which is correct, because
 * the alternative is handing an end user's client the ability to enumerate
 * somebody else's push endpoints.
 */
export async function sendPush(
  client: PushClient,
  deliveries: PushDelivery[],
): Promise<number> {
  if (deliveries.length === 0 || !configure()) return 0;

  const userIds = unique(deliveries.map((delivery) => delivery.userId));
  const subscriptions = await loadSubscriptions(client, userIds);
  if (subscriptions.length === 0) return 0;

  const byUser = new Map<string, StoredSubscription[]>();
  for (const subscription of subscriptions) {
    const existing = byUser.get(subscription.user_id);
    if (existing) existing.push(subscription);
    else byUser.set(subscription.user_id, [subscription]);
  }

  const expired = new Set<string>();
  let sent = 0;

  const attempts = deliveries.flatMap((delivery) =>
    (byUser.get(delivery.userId) ?? []).map(async (subscription) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(delivery.payload),
          { TTL: 24 * 60 * 60 },
        );
        sent += 1;
      } catch (cause) {
        const status = (cause as { statusCode?: number })?.statusCode;
        if (typeof status === "number" && GONE.has(status)) {
          expired.add(subscription.id);
        }
        // Anything else — a timeout, a 5xx, a rate limit — is this send's
        // problem and nobody else's. The next notification tries again.
      }
    }),
  );

  await Promise.allSettled(attempts);
  await pruneExpired(client, [...expired]);
  return sent;
}

async function loadSubscriptions(
  client: PushClient,
  userIds: string[],
): Promise<StoredSubscription[]> {
  const rows: StoredSubscription[] = [];
  for (const batch of chunk(userIds)) {
    const { data, error } = await client
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth")
      .in("user_id", batch);
    if (error || !data) continue;
    rows.push(...data);
  }
  return rows;
}

/** Delete the endpoints that answered 404/410 — see the header note. */
async function pruneExpired(
  client: PushClient,
  subscriptionIds: string[],
): Promise<void> {
  if (subscriptionIds.length === 0) return;
  for (const batch of chunk(subscriptionIds)) {
    await client.from("push_subscriptions").delete().in("id", batch);
  }
}
