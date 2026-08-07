/**
 * The notification fan-out (T059) — one entry point, three channels.
 *
 * contracts/api-routes.md is explicit about the shape: inserting the row IS
 * the notification. Email (T064) and web push (T063) are best-effort mirrors
 * of a row that already exists, and a channel failing must never take the
 * others down (FR-027). Everything that wants to tell a user something goes
 * through `notify()`/`notifyMany()`, which is why the mirrors are wired in at
 * exactly one place — `mirrorToOtherChannels` at the bottom of this file.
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

import type { Database, Tables, TablesInsert } from "@/lib/db";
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
// The mirrors — web push (T063) and email (T064)
//
// The contract both honour (FR-027): a failure in one channel is caught here
// and never propagates. The in-app row has already landed and IS the
// notification, which is why this takes the recipients and returns void —
// there is nothing for a caller to react to.
//
// Both channels re-read what they need from `notifications` rather than being
// handed a payload, because a digest is a query: one email carrying the three
// things that came due tonight beats three emails, and neither the RPC in
// `notifyMaintenanceEmergency` nor `insertOnce` hands back the rows it wrote.
// The user ids plus a short recency window are enough to find them.
//
// WHICH CLIENT DECIDES WHAT ACTUALLY SENDS, and that is not an accident.
// `notifications`, `push_subscriptions` and `profiles` are all scoped to the
// caller, so a mirror driven by a signed-in user's own client can only ever see
// that user's rows — meaning the emergency fan-out, which is addressed to OTHER
// people, delivers in-app only. Every scheduled reminder runs from the daily
// cron on the service role, which is where email and push actually go out
// (data-model.md §RLS #5: the cron is one of the four places that key is
// allowed). The alternative — reaching for the admin client here — would put
// the service role in a module every request path imports, and hand any signed-
// in user's request the ability to enumerate somebody else's push endpoints.
// ---------------------------------------------------------------------------

/**
 * How far back the mirrors look for "what was just announced". Long enough to
 * cover a slow batch insert, short enough that a later notification for the
 * same user cannot re-push last night's reminders.
 */
const MIRROR_WINDOW_MS = 5 * 60 * 1000;

/** Ceiling on one mirror pass, so a large fan-out cannot become a long job. */
const MIRROR_BATCH = 200;

async function mirrorToOtherChannels(
  client: NotifyClient,
  userIds: string[],
): Promise<void> {
  const recipients = unique(userIds);
  if (recipients.length === 0) return;

  try {
    const fresh = await recentlyAnnounced(client, recipients);
    if (fresh.length === 0) return;

    // Independent by contract: `allSettled`, never `all`.
    await Promise.allSettled([
      mirrorToPush(client, fresh),
      mirrorToEmail(client, fresh),
    ]);
  } catch {
    // A mirror is never allowed to be the reason a notification failed.
  }
}

type NotificationRow = Tables<"notifications">;

/** The rows this fan-out just produced, as best as they can be identified. */
async function recentlyAnnounced(
  client: NotifyClient,
  userIds: string[],
): Promise<NotificationRow[]> {
  const since = new Date(Date.now() - MIRROR_WINDOW_MS).toISOString();
  const rows: NotificationRow[] = [];

  for (const batch of chunk(userIds)) {
    const { data, error } = await client
      .from("notifications")
      .select("*")
      .in("user_id", batch)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(MIRROR_BATCH);
    if (error || !data) continue;
    rows.push(...data);
  }
  return rows;
}

/**
 * One banner per notification, tagged by its id so repeats replace.
 *
 * The env check comes before the import, not after: with no VAPID keys the
 * `web-push` module is never loaded at all, which is the same shape the email
 * mirror uses for `resend`. Both libraries are Node-only, and neither belongs
 * in a code path that does nothing.
 */
async function mirrorToPush(
  client: NotifyClient,
  notifications: NotificationRow[],
): Promise<void> {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return;

  const { sendPush } = await import("@/lib/push/server");
  await sendPush(
    client,
    notifications.map((notification) => ({
      userId: notification.user_id,
      payload: {
        title: notification.title,
        body: notification.body,
        url: notification.link_path ?? "/notifications",
        tag: notification.id,
      },
    })),
  );
}

/**
 * One email per person carrying everything of theirs that is worth an
 * interruption, then `email_sent_at` stamped on exactly what was sent.
 *
 * The stamp is the record — it is why the column exists, and it is writable
 * only by the service role (the guard trigger in 0008 refuses an end user's
 * update). A user-driven mirror therefore reads no rows to send in the first
 * place, so the two facts stay consistent.
 */
async function mirrorToEmail(
  client: NotifyClient,
  notifications: NotificationRow[],
): Promise<void> {
  if (!process.env.RESEND_API_KEY) return;

  const { isEmailedNotificationType, sendReminderEmail } = await import(
    "@/lib/email/reminder"
  );
  const { getSiteUrl } = await import("@/lib/supabase/config");

  const sendable = notifications.filter(
    (notification) =>
      notification.email_sent_at === null &&
      isEmailedNotificationType(notification.type),
  );
  if (sendable.length === 0) return;

  const byUser = new Map<string, NotificationRow[]>();
  for (const notification of sendable) {
    const existing = byUser.get(notification.user_id);
    if (existing) existing.push(notification);
    else byUser.set(notification.user_id, [notification]);
  }

  const { data: profiles } = await client
    .from("profiles")
    .select("id, full_name, email")
    .in("id", [...byUser.keys()]);

  const siteUrl = getSiteUrl();
  const sentIds: string[] = [];

  for (const profile of profiles ?? []) {
    const items = byUser.get(profile.id);
    if (!items || !profile.email) continue;

    const { sent } = await sendReminderEmail({
      to: profile.email,
      name: profile.full_name,
      siteUrl,
      // Oldest first, so the digest reads in the order things happened.
      items: [...items]
        .reverse()
        .map((notification) => ({
          type: notification.type,
          title: notification.title,
          body: notification.body,
          linkPath: notification.link_path,
        })),
    });
    if (sent) sentIds.push(...items.map((notification) => notification.id));
  }

  for (const batch of chunk(sentIds)) {
    await client
      .from("notifications")
      .update({ email_sent_at: new Date().toISOString() })
      .in("id", batch);
  }
}
