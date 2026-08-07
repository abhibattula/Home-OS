import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

/**
 * POST/DELETE /api/push/subscribe — session guard (T063).
 *
 * Registers or forgets ONE browser's push endpoint. It runs on the caller's
 * own RLS-scoped client, which is the whole security story: every policy on
 * `push_subscriptions` is `user_id = auth.uid()` (0008), so this route cannot
 * be used to read, plant, or delete anybody else's endpoint however the body is
 * shaped. A leaked endpoint plus the VAPID private key is the ability to push
 * to someone else's phone, which is why that table has no shared-property path
 * at all.
 *
 * The endpoint is the subscription's identity and is globally unique, so a
 * re-subscribe REPLACES the row rather than adding one. Without that, every
 * browser-profile reset would leave a dead endpoint behind for every future
 * send to time out against.
 */
export const dynamic = "force-dynamic";

const subscribeBody = z.object({
  endpoint: z.url().max(2000),
  keys: z.object({
    p256dh: z.string().min(1).max(255),
    auth: z.string().min(1).max(255),
  }),
  userAgent: z.string().max(500).nullish(),
});

const unsubscribeBody = z.object({
  endpoint: z.url().max(2000),
});

async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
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

  const parsed = subscribeBody.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }

  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      user_id: user.id,
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
      user_agent: parsed.data.userAgent ?? null,
    },
    { onConflict: "endpoint" },
  );
  if (error) {
    // The one refusal that is not a bug: a shared browser profile whose
    // endpoint is already registered to a different account. Say so plainly.
    return NextResponse.json(
      {
        error:
          error.code === "42501"
            ? "This browser is already registered to another account."
            : error.message,
      },
      { status: error.code === "42501" ? 403 : 500 },
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}

export async function DELETE(request: NextRequest) {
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

  const parsed = unsubscribeBody.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }

  // No `.eq("user_id", ...)`: the DELETE policy already pins it, and adding the
  // filter here would suggest the policy were optional.
  const { error } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", parsed.data.endpoint);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
