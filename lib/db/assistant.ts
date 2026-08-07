"use server";
/**
 * Assistant thread persistence (T070) — the caller's RLS-scoped client
 * throughout, like every other module in lib/db.
 *
 * The policies in 0009_assistant.sql are `user_id = auth.uid()` for every verb,
 * so nothing below checks who owns what: a thread that is not yours simply is
 * not there. That is also what makes `ensureThread` safe even though the thread
 * id arrives from the browser — an id belonging to somebody else is invisible
 * to the SELECT and collides on the INSERT, so the answer is "no", never
 * "here you go".
 *
 * A turn is persisted as one idempotent upsert of the whole message list. The
 * SDK hands `onFinish` the complete, updated conversation and both ends
 * generate UUID message ids, so re-delivering a stream rewrites the same rows
 * rather than duplicating the transcript. `ordinal` carries the order because
 * created_at cannot: a whole turn lands in one statement.
 *
 * This is a `"use server"` module, so every export below is reachable from the
 * browser as a server action — including the two that write. That is fine here,
 * and it is fine for the same reason the assistant's tools are: the policies
 * decide, not the caller. The worst a hostile client can do with
 * `saveAssistantMessages` is write nonsense into its own transcript, which it
 * could already do by typing. Nothing here can name another user's thread.
 */
import { revalidatePath } from "next/cache";

import type { Json, Tables } from "@/lib/db";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

/** A UIMessage as it is stored: the SDK's own role + parts, nothing added. */
export interface StoredAssistantMessage {
  id: string;
  role: "system" | "user" | "assistant";
  parts: unknown[];
}

export interface AssistantThreadSummary {
  id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
}

/** How many threads the switcher lists. Older ones stay readable by id. */
const THREAD_LIMIT = 30;

/** How long a thread title may be before it stops being a label. */
const TITLE_MAX = 70;

function isStoredRole(role: string): role is StoredAssistantMessage["role"] {
  return role === "system" || role === "user" || role === "assistant";
}

/**
 * A thread's name, taken from the first thing the user said. Threads are named
 * once and never renamed by the machine — a conversation that wanders is still
 * the conversation you started.
 */
export async function assistantThreadTitle(text: string): Promise<string> {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat === "") return "New conversation";
  return flat.length > TITLE_MAX ? `${flat.slice(0, TITLE_MAX - 1)}…` : flat;
}

/** The caller's conversations, most recently active first. */
export async function listAssistantThreads(): Promise<AssistantThreadSummary[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assistant_threads")
    .select("id, title, created_at, updated_at")
    .order("updated_at", { ascending: false })
    .limit(THREAD_LIMIT);
  if (error || !data) return [];
  return data;
}

/** One thread's row, or null when it is not the caller's. */
export async function getAssistantThread(
  threadId: string,
): Promise<Tables<"assistant_threads"> | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assistant_threads")
    .select("*")
    .eq("id", threadId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

/**
 * The transcript, in order — what the chat page hands `useChat` as its initial
 * messages, and therefore what makes a reloaded conversation look like the one
 * that was there before, approval cards and denials included.
 */
export async function loadAssistantMessages(
  threadId: string,
): Promise<StoredAssistantMessage[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assistant_messages")
    .select("id, role, parts")
    .eq("thread_id", threadId)
    .order("ordinal", { ascending: true });
  if (error || !data) return [];

  return data
    .filter((row) => isStoredRole(row.role))
    .map((row) => ({
      id: row.id,
      role: row.role as StoredAssistantMessage["role"],
      parts: Array.isArray(row.parts) ? (row.parts as unknown[]) : [],
    }));
}

/**
 * The caller's thread with this id, creating it if it is new. Returns null when
 * the id is already taken by somebody else's conversation — the one case the
 * chat route must refuse rather than silently start a fresh thread in.
 */
export async function ensureAssistantThread(
  threadId: string,
  title: string,
): Promise<Tables<"assistant_threads"> | null> {
  if (!isSupabaseConfigured()) return null;

  const existing = await getAssistantThread(threadId);
  if (existing) return existing;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from("assistant_threads")
    .insert({ id: threadId, user_id: user.id, title })
    .select("*")
    .single();
  // 23505 = the id belongs to a thread this caller cannot see. Refuse.
  if (error || !data) return null;
  return data;
}

/**
 * Persist a turn: the whole conversation, upserted by message id. Returns false
 * when the write was refused, which the route logs and swallows — a
 * conversation the user just had should not disappear from their screen because
 * the database hiccuped on the way to storing it.
 */
export async function saveAssistantMessages(
  threadId: string,
  messages: StoredAssistantMessage[],
): Promise<boolean> {
  if (!isSupabaseConfigured() || messages.length === 0) return false;
  const supabase = await createClient();

  const rows = messages.map((message, ordinal) => ({
    id: message.id,
    thread_id: threadId,
    ordinal,
    role: message.role,
    parts: (message.parts ?? []) as unknown as Json,
  }));

  const { error } = await supabase
    .from("assistant_messages")
    .upsert(rows, { onConflict: "id" });
  return !error;
}

/** Delete a conversation. The transcript cascades with it (0009). */
export async function deleteAssistantThread(
  formData: FormData,
): Promise<void> {
  const threadId = String(formData.get("threadId") ?? "").trim();
  if (!isSupabaseConfigured() || threadId === "") return;

  const supabase = await createClient();
  await supabase.from("assistant_threads").delete().eq("id", threadId);
  revalidatePath("/assistant");
}
