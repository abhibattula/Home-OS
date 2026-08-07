/**
 * Message validators (T055, FR-016) — shared by the chat composer, the
 * `sendMessage` server action, and the assistant's messaging tool later
 * (Constitution: validators are shared, never duplicated).
 *
 * Mirrors `messages` in 0007_maintenance_chat.sql: a non-blank body, a thread
 * the sender belongs to (enforced by RLS, not here), and no edit path — the
 * table has no UPDATE policy because a sent message is a record.
 */
import { z } from "zod";

import { uuid } from "@/lib/validators/common";

/** Long enough for a paragraph about a leak, short enough to stay a chat. */
export const MESSAGE_MAX_LENGTH = 4000;

export const messageCreate = z.object({
  thread_id: uuid,
  body: z
    .string({ error: "Type a message first." })
    .trim()
    .min(1, "Type a message first.")
    .max(
      MESSAGE_MAX_LENGTH,
      `Keep a message under ${MESSAGE_MAX_LENGTH} characters.`,
    ),
});

export type MessageCreate = z.infer<typeof messageCreate>;

/** Marking a thread read is just its id — the timestamp is `now()`. */
export const threadRead = z.object({ thread_id: uuid });

/** The preview line on a thread row: one line, never a wall of text. */
export function messagePreview(body: string, max = 120): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
