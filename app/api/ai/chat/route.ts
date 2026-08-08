import { createAgentUIStreamResponse } from "ai";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { createAssistantAgent } from "@/lib/ai/assistant";
import {
  assistantThreadTitle,
  ensureAssistantThread,
  saveAssistantMessages,
  type StoredAssistantMessage,
} from "@/lib/db/assistant";
import { getActiveMemberships } from "@/lib/db/memberships";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { todayIso } from "@/lib/utils/dates";
import { rateLimit } from "@/lib/utils/rate-limit";
import { uuid } from "@/lib/validators/common";

/**
 * POST /api/ai/chat — session guard, streaming (contracts/api-routes.md).
 *
 * Request: `{ threadId, messages }` — an AI SDK UIMessage payload.
 * Response: a UIMessage stream. On finish the whole conversation is upserted
 * into `assistant_threads` / `assistant_messages`, so reloading `/assistant`
 * shows exactly what happened, approval cards and denials included.
 *
 * Four things are load-bearing here:
 *
 *   1. **Every tool runs as the caller.** The agent's tools (lib/ai/tools) use
 *      the request's own RLS-scoped Supabase client and never the service role.
 *      This route therefore performs no authorization of its own beyond "is
 *      there a session": what the assistant can reach is exactly what the
 *      signed-in user can reach, decided by the policies (Constitution P1).
 *   2. **Scope is injected, not asked for.** The system prompt is built from
 *      the caller's own memberships, read here through their client. Nothing in
 *      the request body can widen it — a `threadId` for somebody else's
 *      conversation is refused, and a `messages` array is only ever the
 *      transcript of this user's own chat.
 *   3. **Writes wait for a human.** The four write tools carry `needsApproval`,
 *      so the loop pauses and the browser renders an Approve/Deny card. Denial
 *      never reaches the tool's `execute`. Approvals are not HMAC-signed
 *      (`experimental_toolApprovalSecret`) on purpose: the only party who could
 *      forge one is the user themselves, approving their own write, under their
 *      own RLS scope — which is what the button does anyway.
 *   4. **Persistence cannot break the answer.** The upsert happens in
 *      `onFinish`, after the stream has been delivered; a failure there is
 *      logged and swallowed rather than costing the user the reply they are
 *      already reading.
 *
 * There is also a throttle (T087), and it is a spend guard rather than a
 * security control: every turn here is a model call and up to eight tool
 * steps, so a stuck client retrying in a loop is the one realistic way this
 * route costs real money. It keys on `user.id` rather than an IP — the id
 * comes from the session, cannot be forged with a header, and is already in
 * hand by the time the check runs.
 */
export const dynamic = "force-dynamic";

/**
 * Up to eight tool steps, each of which may be a database round trip and a
 * model call. Sixty seconds is the ceiling the contract sets and comfortably
 * more than the loop needs; a run that reaches it was stuck.
 */
export const maxDuration = 60;

/**
 * The envelope. `messages` is validated properly by the SDK against the actual
 * tool set (`validateUIMessages` inside `createAgentUIStreamResponse`), so this
 * only has to establish that the body is the right shape and that the thread id
 * is a uuid — everything else would be a second, weaker copy of a check the SDK
 * already does better.
 */
const chatBody = z.object({
  threadId: uuid,
  messages: z.array(z.unknown()).min(1).max(200),
});

/**
 * Twenty turns in five minutes. A real conversation — questions, an approval,
 * a follow-up — sits well under it; a client stuck in a resend loop hits it
 * within seconds.
 */
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX = 20;

/** The first thing the user said, used to name a brand-new thread. */
function firstUserText(messages: unknown[]): string {
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    const candidate = message as { role?: string; parts?: unknown };
    if (candidate.role !== "user" || !Array.isArray(candidate.parts)) continue;
    const text = candidate.parts
      .filter(
        (part): part is { type: "text"; text: string } =>
          !!part &&
          typeof part === "object" &&
          (part as { type?: string }).type === "text" &&
          typeof (part as { text?: string }).text === "string",
      )
      .map((part) => part.text)
      .join(" ");
    if (text.trim() !== "") return text;
  }
  return "";
}

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: SUPABASE_NOT_CONFIGURED_MESSAGE },
      { status: 503 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const throttle = rateLimit({
    bucket: "ai:chat",
    key: user.id,
    windowMs: RATE_WINDOW_MS,
    max: RATE_MAX,
  });
  if (throttle.limited) {
    return NextResponse.json(
      {
        error:
          "That is a lot of questions in a short time. Give it a minute and ask again.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(throttle.retryAfterSeconds) },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON." }, { status: 400 });
  }

  const parsed = chatBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }
  const { threadId, messages } = parsed.data;

  const thread = await ensureAssistantThread(
    threadId,
    await assistantThreadTitle(firstUserText(messages)),
  );
  if (!thread) {
    // Either the id belongs to somebody else's conversation or the insert was
    // refused. Same answer either way — it is not this caller's thread.
    return NextResponse.json(
      { error: "That conversation is not available." },
      { status: 404 },
    );
  }

  const [memberships, profile] = await Promise.all([
    getActiveMemberships(supabase, user.id),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);

  let agent;
  try {
    agent = createAssistantAgent({
      userName: profile.data?.full_name ?? null,
      memberships,
      today: todayIso(),
    });
  } catch (thrown) {
    // No API key and no AI_MOCK — the assistant is unavailable, and says so
    // rather than failing halfway through a stream (Constitution P3).
    return NextResponse.json(
      {
        error:
          thrown instanceof Error
            ? thrown.message
            : "The assistant is not available right now.",
      },
      { status: 503 },
    );
  }

  return createAgentUIStreamResponse({
    agent,
    uiMessages: messages,
    // Both ends mint UUIDs so persistence is an upsert on the message id and a
    // re-delivered stream cannot duplicate the transcript (0009_assistant.sql).
    generateMessageId: () => crypto.randomUUID(),
    onFinish: async ({ messages: finished }) => {
      const stored = finished.map(
        (message): StoredAssistantMessage => ({
          id: message.id,
          role: message.role,
          parts: message.parts,
        }),
      );
      const saved = await saveAssistantMessages(threadId, stored);
      if (!saved) {
        console.error(
          `[assistant] could not persist thread ${threadId}; the reply was still delivered.`,
        );
      }
    },
    onError: (error) =>
      error instanceof Error
        ? error.message
        : "The assistant hit a problem answering that.",
  });
}
