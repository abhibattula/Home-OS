import { NextResponse, type NextRequest } from "next/server";

import { triageRequest } from "@/lib/db/maintenance";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/utils/rate-limit";
import { triageRequestBody } from "@/lib/validators/maintenance";

/**
 * POST /api/ai/triage — session guard (contracts/api-routes.md).
 *
 * Request: `{ requestId: uuid }`. Response 200: `{ triage, model }` — the same
 * object that was just written to `maintenance_requests.ai_triage`, with
 * `category` and the mapped `priority` copied onto the request as
 * owner-overridable defaults.
 *
 * Three rules, all load-bearing:
 *
 *   1. **The read goes through the caller's RLS-scoped client.** The photos
 *      and the description are pulled from the row server-side, so the body
 *      cannot widen what the model sees; a request the caller cannot see
 *      returns 404 for the same reason its page would (Constitution P1).
 *   2. **Failure changes nothing.** A model or parse failure is a 502 and the
 *      request is untouched — still open, still in its thread, still ready to
 *      be triaged again. This route is called fire-and-forget after
 *      submission, so "the AI was down" must never mean "the leak was not
 *      reported" (Constitution P3).
 *   3. **A human beats the model.** If the request already carries a triage,
 *      or an owner has assigned it since it was filed, the write is refused
 *      and the answer is 409 rather than an overwrite.
 *
 * The whole thing runs on fixtures under `AI_MOCK=1`, keys or no keys.
 *
 * A throttle (T087) sits behind the session guard. It protects spend, not
 * data — a triage sends photos to a vision model, so a retry loop is the
 * expensive failure mode here — and it keys on `user.id` rather than an IP,
 * because the id comes from the session and cannot be forged with a header.
 */
export const dynamic = "force-dynamic";

/** A triage is one short model call; the default budget is ample. */
export const maxDuration = 30;

/**
 * Twelve reads in five minutes. Triage is normally fired once per submitted
 * request and otherwise only by the "read it again" button, so a person will
 * never see this; a loop retrying a 502 will.
 */
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX = 12;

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
    bucket: "ai:triage",
    key: user.id,
    windowMs: RATE_WINDOW_MS,
    max: RATE_MAX,
  });
  if (throttle.limited) {
    return NextResponse.json(
      {
        error:
          "That is a lot of AI reads in a short time. Give it a minute and try again — the request itself is unchanged.",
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

  const parsed = triageRequestBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }

  const result = await triageRequest(parsed.data.requestId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(
    { triage: result.triage, model: result.model },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
