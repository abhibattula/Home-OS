"use server";
/**
 * Thread + message server actions (T055, FR-016) — the caller's RLS-scoped
 * client throughout.
 *
 * Three things about this module are deliberate:
 *
 *   1. **Nothing here creates a thread or seats a participant.** Both are
 *      database triggers (0007_maintenance_chat.sql): a maintenance request
 *      brings its thread and its people with it, and assigning the work seats
 *      the assignee. App code that duplicated that would eventually disagree
 *      with it.
 *   2. **Visibility is not re-implemented.** Every query below is written as if
 *      the caller could see everything; `messages`, `threads` and
 *      `thread_participants` are participant-scoped by policy, so a thread the
 *      caller is not in simply returns no rows.
 *   3. **Unread is derived, never stored.** `thread_participants.last_read_at`
 *      is the only state; a count is "messages newer than that, from someone
 *      else". One scan answers it for every thread at once — see
 *      MESSAGE_SCAN_LIMIT.
 */
import { revalidatePath } from "next/cache";

import type { Enums, Tables } from "@/lib/db";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { personName } from "@/lib/utils/format";
import { formString, withFormErrors, type ActionState } from "@/lib/utils/form";
import { messageCreate } from "@/lib/validators/message";

/**
 * How many recent messages one sweep reads to build every thread preview and
 * unread count on a page. A demo-scale mailbox is far below this; a busier one
 * would under-count the oldest thread's badge rather than issue one COUNT per
 * thread on every render (Constitution P4 — free-tier discipline).
 */
const MESSAGE_SCAN_LIMIT = 500;

/** The `sender` join every message read carries, so names never need a lookup. */
const MESSAGE_SELECT =
  "id, thread_id, sender_id, body, created_at, sender:profiles!sender_id(id, full_name, email)";

export interface MessageSender {
  id: string;
  full_name: string | null;
  email: string | null;
}

export interface ThreadMessage extends Tables<"messages"> {
  sender: MessageSender | null;
}

/** One row of a messages list: who it is with, what was last said, how much is new. */
export interface ThreadSummary {
  id: string;
  property_id: string;
  property_name: string | null;
  kind: Enums<"thread_kind">;
  title: string | null;
  created_at: string;
  unread: number;
  last_message: {
    body: string;
    created_at: string;
    sender_id: string;
    sender_name: string;
  } | null;
  /** Set for a maintenance thread — the request it hangs off. */
  request: {
    id: string;
    title: string;
    status: Enums<"request_status">;
  } | null;
}

/** A thread with everything its page needs, or null when RLS hides it. */
export interface ThreadDetail {
  thread: Tables<"threads">;
  property_name: string | null;
  participants: MessageSender[];
  messages: ThreadMessage[];
  request: {
    id: string;
    title: string;
    status: Enums<"request_status">;
  } | null;
}

function revalidateMessages(propertyId?: string | null): void {
  revalidatePath("/messages");
  if (propertyId) {
    revalidatePath(`/portal/${propertyId}/messages`);
    revalidatePath(`/properties/${propertyId}/maintenance`);
    revalidatePath(`/portal/${propertyId}/maintenance`);
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** The whole history of one thread, oldest first — the order it is read in. */
export async function listThreadMessages(
  threadId: string,
): Promise<ThreadMessage[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("messages")
    .select(MESSAGE_SELECT)
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true });
  if (error || !data) return [];
  return data as unknown as ThreadMessage[];
}

/**
 * One thread, its roster, its history, and the maintenance request it belongs
 * to when it has one. Null when the caller is not a participant — the same
 * answer a thread that does not exist gives.
 */
export async function getThreadDetail(
  threadId: string,
): Promise<ThreadDetail | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();

  const { data: thread } = await supabase
    .from("threads")
    .select("*, property:properties(name)")
    .eq("id", threadId)
    .maybeSingle();
  if (!thread) return null;

  const [{ data: participants }, { data: request }, messages] = await Promise.all([
    supabase
      .from("thread_participants")
      .select("user_id, profile:profiles!user_id(id, full_name, email)")
      .eq("thread_id", threadId),
    supabase
      .from("maintenance_requests")
      .select("id, title, status")
      .eq("thread_id", threadId)
      .maybeSingle(),
    listThreadMessages(threadId),
  ]);

  const { property, ...row } = thread as unknown as Tables<"threads"> & {
    property: { name: string } | null;
  };

  return {
    thread: row,
    property_name: property?.name ?? null,
    participants: (participants ?? [])
      .map(
        (entry) =>
          (entry as unknown as { profile: MessageSender | null }).profile,
      )
      .filter((profile): profile is MessageSender => profile !== null),
    messages,
    request: request ?? null,
  };
}

/**
 * Every thread the caller is in, most recently active first, with its unread
 * count and last line. `propertyId` narrows it to one property (the portal);
 * omitting it spans everything they belong to (the dashboard).
 */
export async function listThreads(
  propertyId?: string,
): Promise<ThreadSummary[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data: seats } = await supabase
    .from("thread_participants")
    .select("thread_id, last_read_at")
    .eq("user_id", user.id);
  if (!seats || seats.length === 0) return [];

  const lastRead = new Map(
    seats.map((seat) => [seat.thread_id, seat.last_read_at]),
  );
  const ids = [...lastRead.keys()];

  let threadQuery = supabase
    .from("threads")
    .select("id, property_id, kind, title, created_at, property:properties(name)")
    .in("id", ids);
  if (propertyId) threadQuery = threadQuery.eq("property_id", propertyId);

  const [{ data: threads }, { data: requests }, { data: recent }] =
    await Promise.all([
      threadQuery,
      supabase
        .from("maintenance_requests")
        .select("id, thread_id, title, status")
        .in("thread_id", ids),
      supabase
        .from("messages")
        .select("id, thread_id, sender_id, body, created_at, sender:profiles!sender_id(full_name, email)")
        .in("thread_id", ids)
        .order("created_at", { ascending: false })
        .limit(MESSAGE_SCAN_LIMIT),
    ]);
  if (!threads || threads.length === 0) return [];

  const requestByThread = new Map(
    (requests ?? []).map((request) => [request.thread_id, request]),
  );

  interface ScannedMessage {
    thread_id: string;
    sender_id: string;
    body: string;
    created_at: string;
    sender: { full_name: string | null; email: string | null } | null;
  }

  const summaries = threads.map((row) => {
    const { property, ...thread } = row as unknown as {
      id: string;
      property_id: string;
      kind: Enums<"thread_kind">;
      title: string | null;
      created_at: string;
      property: { name: string } | null;
    };
    const request = requestByThread.get(thread.id) ?? null;
    const readAt = lastRead.get(thread.id) ?? null;

    let unread = 0;
    let last: ScannedMessage | null = null;
    for (const entry of (recent ?? []) as unknown as ScannedMessage[]) {
      if (entry.thread_id !== thread.id) continue;
      // Ordered newest-first, so the first hit is the preview line.
      if (!last) last = entry;
      if (entry.sender_id === user.id) continue;
      if (readAt === null || entry.created_at > readAt) unread += 1;
    }

    return {
      id: thread.id,
      property_id: thread.property_id,
      property_name: property?.name ?? null,
      kind: thread.kind,
      title: thread.title,
      created_at: thread.created_at,
      unread,
      last_message: last
        ? {
            body: last.body,
            created_at: last.created_at,
            sender_id: last.sender_id,
            sender_name: personName(last.sender),
          }
        : null,
      request: request
        ? { id: request.id, title: request.title, status: request.status }
        : null,
    } satisfies ThreadSummary;
  });

  return summaries.sort((a, b) => {
    const left = a.last_message?.created_at ?? a.created_at;
    const right = b.last_message?.created_at ?? b.created_at;
    return right.localeCompare(left);
  });
}

/**
 * Unread messages per thread for the ids given — what the maintenance list
 * rows badge themselves with. Threads the caller is not in are simply absent.
 */
export async function unreadByThread(
  threadIds: string[],
): Promise<Record<string, number>> {
  if (!isSupabaseConfigured() || threadIds.length === 0) return {};
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return {};

  const { data: seats } = await supabase
    .from("thread_participants")
    .select("thread_id, last_read_at")
    .eq("user_id", user.id)
    .in("thread_id", threadIds);
  if (!seats || seats.length === 0) return {};

  const lastRead = new Map(
    seats.map((seat) => [seat.thread_id, seat.last_read_at]),
  );
  const { data: recent } = await supabase
    .from("messages")
    .select("thread_id, sender_id, created_at")
    .in("thread_id", [...lastRead.keys()])
    .neq("sender_id", user.id)
    .order("created_at", { ascending: false })
    .limit(MESSAGE_SCAN_LIMIT);

  const counts: Record<string, number> = {};
  for (const entry of recent ?? []) {
    const readAt = lastRead.get(entry.thread_id) ?? null;
    if (readAt !== null && entry.created_at <= readAt) continue;
    counts[entry.thread_id] = (counts[entry.thread_id] ?? 0) + 1;
  }
  return counts;
}

/** Everything unread, everywhere — the number on the bell. */
export async function unreadTotal(): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return 0;

  const { data: seats } = await supabase
    .from("thread_participants")
    .select("thread_id, last_read_at")
    .eq("user_id", user.id);
  if (!seats || seats.length === 0) return 0;

  const counts = await unreadByThread(seats.map((seat) => seat.thread_id));
  return Object.values(counts).reduce((total, count) => total + count, 0);
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export interface SendMessageState extends ActionState {
  /** The row as it landed, so the composer can settle its optimistic copy. */
  message?: ThreadMessage;
}

/**
 * Say something in a thread. The INSERT policy checks both halves — the sender
 * is the caller, and the caller is a participant — so this action carries no
 * permission logic of its own, only the friendly sentence for a refusal.
 */
export async function sendMessage(
  formData: FormData,
): Promise<SendMessageState> {
  return withFormErrors<SendMessageState>(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const parsed = messageCreate.safeParse({
      thread_id: formString(formData, "thread_id"),
      body: formData.get("body"),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return { error: "Sign in again to send that message." };
    }

    const { data, error } = await supabase
      .from("messages")
      .insert({ ...parsed.data, sender_id: user.id })
      .select(MESSAGE_SELECT)
      .single();
    if (error || !data) {
      return {
        error:
          error?.code === "42501"
            ? "You are not part of this conversation."
            : (error?.message ?? "That message could not be sent."),
      };
    }

    // Sending is also reading: nothing you just typed should stay unread.
    await stampRead(supabase, parsed.data.thread_id, user.id);
    revalidateMessages(formString(formData, "propertyId") || null);
    return { ok: true, message: data as unknown as ThreadMessage };
  });
}

/**
 * Stamp `last_read_at` — called when a thread is opened and again as messages
 * arrive while it is on screen. A participant may update their own row (0007);
 * the guard trigger narrows that to this one column.
 */
export async function markThreadRead(
  threadId: string,
  propertyId?: string,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  if (!threadId) return { error: "Which thread?" };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in again." };

  const stamped = await stampRead(supabase, threadId, user.id);
  if (!stamped) return { error: "That thread could not be marked read." };

  revalidateMessages(propertyId ?? null);
  return { ok: true };
}

async function stampRead(
  supabase: Awaited<ReturnType<typeof createClient>>,
  threadId: string,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("thread_participants")
    .update({ last_read_at: new Date().toISOString() })
    .eq("thread_id", threadId)
    .eq("user_id", userId)
    .select("thread_id");
  return !error && Boolean(data && data.length > 0);
}
