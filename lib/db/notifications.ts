/**
 * The notification fan-out (T059) — one entry point, three channels.
 *
 * contracts/api-routes.md is explicit about the shape: inserting the row IS
 * the notification. Email (T064) and web push (T063) are best-effort mirrors
 * of a row that already exists, and a channel failing must never take the
 * others down (FR-027). Everything that wants to tell a user something goes
 * through `notify()`/`notifyMany()` so there is exactly one place those
 * mirrors ever need to be wired in — see the SEAM notes at the bottom.
 *
 * WHICH CLIENT: the caller passes one, and that is not a detail.
 *   * The daily cron passes the service-role client, because a reminder is
 *     addressed to somebody who is not making a request.
 *   * Anything acting for a signed-in user passes that user's RLS client and
 *     can therefore only ever notify *themselves* — `notifications` is
 *     strictly `user_id = auth.uid()` for every verb (0008).
 * The one cross-user notification an end user can cause — an emergency triage
 * telling the landlord — is not an exception to that rule but a narrow
 * SECURITY DEFINER function that takes no text from the caller
 * (`notifyMaintenanceEmergency` below).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, TablesInsert } from "@/lib/db";
import { chunk, unique } from "@/lib/utils/collections";

import { insertOnce } from "./insert-once";

/** Any Supabase client over our schema: the caller's, or the service role's. */
export type NotifyClient = SupabaseClient<Database>;

/**
 * The `notifications.type` vocabulary. Free text in the database on purpose
 * (data-model.md), listed here so the UI can switch on it and so a new kind of
 * reminder is one line rather than a migration.
 */
export const NOTIFICATION_TYPES = [
  "rent_due",
  "lease_ending",
  "warranty_expiring",
  "appliance_aging",
  "task_due",
  "maintenance_emergency",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body?: string | null;
  /** In-app destination, e.g. `/properties/{id}/leases`. */
  linkPath?: string | null;
  propertyId?: string | null;
  /**
   * Names the FACT being announced — "rent for lease X on 2026-09-01" — never
   * the run announcing it. Unique per user (0008), so a second cron sweep on
   * the same day, a retried invocation and a hand-fired `curl` all insert
   * nothing. Omit it only when a repeat genuinely is a new notification.
   */
  dedupeKey?: string | null;
}

export interface NotifyEntry extends NotifyInput {
  userId: string;
}

/** How a (user, dedupe key) pair is compared. Not persisted anywhere. */
function announcementKey(userId: string, dedupeKey: string): string {
  return userId + " " + dedupeKey;
}

function toRow(entry: NotifyEntry): TablesInsert<"notifications"> {
  return {
    user_id: entry.userId,
    property_id: entry.propertyId ?? null,
    type: entry.type,
    title: entry.title,
    body: entry.body ?? null,
    link_path: entry.linkPath ?? null,
    dedupe_key: entry.dedupeKey ?? null,
  };
}

/**
 * Tell one user one thing. Returns true when a row was created — false when
 * the same fact had already been announced, or when the write was refused.
 */
export async function notify(
  client: NotifyClient,
  userId: string,
  input: NotifyInput,
): Promise<boolean> {
  const created = await notifyMany(client, [{ userId, ...input }]);
  return created > 0;
}

/**
 * The batched form, which is what the cron actually uses: one reminder pass
 * produces a few hundred rows across every property, and they belong in as few
 * round trips as the duplicates allow.
 *
 * Already-announced facts are filtered out before the insert (one SELECT over
 * the dedupe keys), so the ordinary second-run-of-the-day path writes nothing
 * at all; the unique index is still what makes the guarantee, and `insertOnce`
 * is what stops a race turning into a failed cron.
 */
export async function notifyMany(
  client: NotifyClient,
  entries: NotifyEntry[],
): Promise<number> {
  if (entries.length === 0) return 0;

  const fresh = await withoutAlreadyAnnounced(client, dedupeWithin(entries));
  if (fresh.length === 0) return 0;

  const rows = fresh.map(toRow);
  const { created, rejected } = await insertOnce(rows, (batch) =>
    client.from("notifications").insert(batch).select("id"),
  );

  if (created > 0) {
    const refused = new Set(rejected);
    await mirrorToOtherChannels(
      client,
      rows.filter((row) => !refused.has(row)).map((row) => row.user_id),
    );
  }
  return created;
}

/**
 * Collapse repeats inside one batch. A user who is both the owner of a
 * property and named on the lease would otherwise be handed the same rent
 * reminder twice in a single statement — which the unique index would refuse,
 * costing the whole batch a row-at-a-time replay for no reason.
 */
function dedupeWithin(entries: NotifyEntry[]): NotifyEntry[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (!entry.dedupeKey) return true;
    const key = announcementKey(entry.userId, entry.dedupeKey);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Drop entries whose dedupe key is already on a row for that user. Best
 * effort: if the lookup fails we simply attempt the insert, and the unique
 * index refuses the duplicates.
 */
async function withoutAlreadyAnnounced(
  client: NotifyClient,
  entries: NotifyEntry[],
): Promise<NotifyEntry[]> {
  const keyed = entries.filter((entry) => Boolean(entry.dedupeKey));
  if (keyed.length === 0) return entries;

  // Chunked because a PostgREST filter list travels in the URL, and one
  // night's reminders are a few hundred keys of forty characters each.
  const announced = new Set<string>();
  for (const batch of chunk(keyed)) {
    const { data, error } = await client
      .from("notifications")
      .select("user_id, dedupe_key")
      .in("user_id", unique(batch.map((entry) => entry.userId)))
      .in("dedupe_key", unique(batch.map((entry) => entry.dedupeKey!)));
    if (error || !data) return entries;
    for (const row of data) {
      if (row.dedupe_key !== null) {
        announced.add(announcementKey(row.user_id, row.dedupe_key));
      }
    }
  }

  return entries.filter(
    (entry) =>
      !entry.dedupeKey ||
      !announced.has(announcementKey(entry.userId, entry.dedupeKey)),
  );
}

/**
 * Raise the alarm on a maintenance request the model triaged as an emergency.
 *
 * Goes through `notify_maintenance_emergency` (0008) rather than an insert,
 * because the recipients are other people: the property's owners and managers,
 * seated in the request's thread. `notifications` admits no cross-user insert
 * from an end user, and the alternative — the service role — is reserved for
 * cron, the seeder, the Edge Function and invitation acceptance
 * (data-model.md §RLS #5). The function takes only the request id and reads
 * every word of the notification off the row, so a tenant calling it cannot
 * put text in anybody's inbox.
 *
 * Never throws: an emergency that cannot be announced must still be an
 * emergency that was recorded.
 */
export async function notifyMaintenanceEmergency(
  client: NotifyClient,
  requestId: string,
): Promise<number> {
  try {
    const { data, error } = await client.rpc("notify_maintenance_emergency", {
      p_request_id: requestId,
    });
    const notified = error || !Array.isArray(data) ? [] : data;
    if (notified.length === 0) return 0;

    await mirrorToOtherChannels(client, notified);
    return notified.length;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// SEAMS — email (T064) and web push (T063)
//
// Both are deliberately unimplemented here. What lands in this function, and
// nowhere else:
//
//   * T063 — read `push_subscriptions` for the notified users and send each a
//     Web Push payload via lib/push/server.ts. A 404/410 from the push service
//     means the subscription is dead: delete the row rather than retrying it.
//   * T064 — render lib/email/reminder.tsx and send through Resend, then stamp
//     `notifications.email_sent_at` on the rows that were delivered. That
//     column exists for this and is writable only by the service role (0008),
//     so the digest is sent from the cron, not from a user's client.
//
// The contract both must honour (FR-027): a failure in one channel is caught
// here and never propagates — the in-app row has already landed, and that is
// the notification. Which is why this takes the recipients and returns void:
// there is no failure for a caller to react to. Both channels re-read what
// they need from `notifications` (a digest is a query, not a payload), so the
// user ids are the whole handover.
// ---------------------------------------------------------------------------

async function mirrorToOtherChannels(
  client: NotifyClient,
  userIds: string[],
): Promise<void> {
  // Intentionally empty until T063/T064. The parameters are the handover, and
  // are named rather than dropped so the seam reads as a signature to fill in.
  void client;
  void userIds;
}
