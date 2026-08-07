/**
 * SERVICE-ROLE CLIENT — the ONLY permitted import site for the service role
 * key (Constitution P1). Allowed consumers: the daily cron route, the demo
 * seeder/reset, Edge Function invocation, and invitation acceptance. Nothing
 * else — including AI assistant tools — may use this; all user-facing reads
 * and writes go through the caller's RLS-scoped client (client.ts/server.ts).
 * Never import this module from client components.
 */
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";

export function createAdminClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    },
  );
}

/**
 * How long we wait for an Edge Function to answer before hanging up. The
 * extraction worker runs for a minute or more, so waiting for its reply would
 * mean paying for the whole extraction inside a server action. Two seconds is
 * enough for the request to reach Supabase; after that the worker carries on
 * regardless, and the job row — not this response — is the completion signal.
 */
const DISPATCH_TIMEOUT_MS = 2000;

export interface InvokeResult {
  ok: boolean;
  error?: string;
}

/**
 * Fire-and-forget POST to a Supabase Edge Function, authenticated with the
 * service-role key. Kept here because this module is the only permitted site
 * for that key (Constitution P1) — callers get a dispatch result and nothing
 * more privileged.
 *
 * Never throws: every caller treats a failed dispatch as "the job stays
 * queued", which the daily cron sweep picks up within 10 minutes.
 */
export async function invokeEdgeFunction(
  name: string,
  body: unknown,
): Promise<InvokeResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return { ok: false, error: "Supabase service-role env is not configured." };
  }

  try {
    const response = await fetch(
      `${url.replace(/\/+$/, "")}/functions/v1/${name}`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
      },
    );
    void response.body?.cancel();
    return response.ok
      ? { ok: true }
      : { ok: false, error: `${name} responded ${response.status}.` };
  } catch (error) {
    // Hanging up on a worker that is already running is the expected path,
    // not a failure: the request left, the extraction continues.
    const name_ = error instanceof Error ? error.name : "";
    if (name_ === "TimeoutError" || name_ === "AbortError") return { ok: true };
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not reach the extraction worker.",
    };
  }
}
