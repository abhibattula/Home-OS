"use server";
/**
 * The notification centre's read side (T062) — the caller's own RLS-scoped
 * client, always.
 *
 * The write side is lib/db/notifications.ts: `notify()` inserts the row and
 * mirrors it to email and push. This module never creates a notification; it
 * lists what has arrived and moves the one column an end user is permitted to
 * move. `notifications_guard_self_update` (0008) narrows a self-UPDATE to
 * `read_at`, so nothing here needs to police that — an attempt to change
 * anything else comes back as 42501 rather than as a silently rewritten row.
 *
 * Every query is written as if the caller could see everything. They cannot:
 * every policy on the table is `user_id = auth.uid()`, for every verb, with no
 * shared-property widening at all. An inbox belongs to one person.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { Tables } from "@/lib/db";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { formString } from "@/lib/utils/form";

export type Notification = Tables<"notifications">;

/**
 * How much of the inbox one page load reads. Reminders are a handful a week per
 * property; a hundred is several months of them, and the read half of the table
 * grows forever (which is why the unread index is partial).
 */
const INBOX_LIMIT = 100;

/**
 * How many the bell's dropdown shows before "see all". Not exported: a
 * `"use server"` module may only export async functions.
 */
const BELL_PREVIEW_LIMIT = 5;

function revalidateNotifications(): void {
  revalidatePath("/notifications");
  // The bell lives in both shells' layouts, and a layout is only re-rendered
  // when its own path is revalidated.
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** The caller's notifications, newest first. */
export async function listNotifications(
  limit: number = INBOX_LIMIT,
): Promise<Notification[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data;
}

/**
 * The number on the bell. A HEAD count over the partial unread index rather
 * than a fetch-and-length: the badge needs a number, not a hundred rows.
 */
export async function unreadNotificationCount(): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  if (error) return 0;
  return count ?? 0;
}

/** What the bell's dropdown shows: the newest few, read or not. */
export async function recentNotifications(
  limit: number = BELL_PREVIEW_LIMIT,
): Promise<Notification[]> {
  return await listNotifications(limit);
}

// ---------------------------------------------------------------------------
// Writes — read state, and nothing else
// ---------------------------------------------------------------------------

/**
 * Mark one notification read. Idempotent by predicate rather than by index:
 * `read_at is null` means a second click writes nothing and the timestamp keeps
 * saying when it was actually first read.
 *
 * Returns void because it is used as a plain `<form action>`: the centre works
 * with JavaScript switched off, and a failure comes back as `?error=` on the
 * page rather than as a value only a client component could have read.
 */
export async function markNotificationRead(formData: FormData): Promise<void> {
  if (!isSupabaseConfigured()) {
    redirect(
      `/notifications?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`,
    );
  }

  const id = formString(formData, "id");
  if (!id) return;

  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .is("read_at", null);
  // Zero rows is success: it was already read, or it is not the caller's — and
  // the two are indistinguishable on purpose.
  if (error) {
    redirect(`/notifications?error=${encodeURIComponent(error.message)}`);
  }

  revalidateNotifications();
}

/** Clear the whole badge in one go. */
export async function markAllNotificationsRead(): Promise<void> {
  if (!isSupabaseConfigured()) {
    redirect(
      `/notifications?error=${encodeURIComponent(SUPABASE_NOT_CONFIGURED_MESSAGE)}`,
    );
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
  if (error) {
    redirect(`/notifications?error=${encodeURIComponent(error.message)}`);
  }

  revalidateNotifications();
}
