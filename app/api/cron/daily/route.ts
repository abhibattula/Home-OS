import { NextResponse, after } from "next/server";

import { createAdminClient, invokeEdgeFunction } from "@/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/lib/supabase/config";

/**
 * GET /api/cron/daily — Vercel Cron entry point (cron guard).
 *
 * The full contract (contracts/api-routes.md) runs, in order: (1) keep-warm
 * DB ping, (2) recurrence materializer (M5), (3) reminder generation (M5),
 * (4) extraction-job sweep (M3 — implemented below), (5) demo reset (M7).
 */

/** Edge Function name — supabase/functions/process-extraction-job. */
const EXTRACTION_FUNCTION = "process-extraction-job";

/**
 * A job still queued or processing this long after it was created has lost
 * its worker — the invocation never landed, or the function died mid-run.
 */
const STUCK_AFTER_MS = 10 * 60 * 1000;

/** Three tries, then the job is failed with an explanation the UI can show. */
const MAX_ATTEMPTS = 3;

/** Don't let one bad night's backlog turn the daily cron into a long job. */
const SWEEP_BATCH = 25;

interface SweepOutcome {
  /** Jobs re-invoked or given up on. */
  swept: number;
  /** True once a DB round-trip succeeded — this doubles as the keep-warm ping. */
  warmed: boolean;
}

/**
 * Duty 4 — extraction-job sweep.
 *
 * Runs on the service role because it repairs rows no end user owns: an
 * abandoned job belongs to the worker's half of the state machine, which RLS
 * deliberately closes to the app (0006_jobs.sql).
 *
 * `created_at` is the cutoff column rather than `started_at` because it is
 * never null and it is the leading edge of the (status, created_at) index —
 * and a job created more than ten minutes ago that is still unfinished is
 * stuck whichever of the two states it is sitting in.
 */
async function sweepExtractionJobs(): Promise<SweepOutcome> {
  if (!isSupabaseAdminConfigured()) return { swept: 0, warmed: false };

  const supabase = createAdminClient();
  const cutoff = new Date(Date.now() - STUCK_AFTER_MS).toISOString();

  const { data, error } = await supabase
    .from("extraction_jobs")
    .select("id, attempt_count")
    .in("status", ["queued", "processing"])
    .lt("created_at", cutoff)
    .order("created_at", { ascending: true })
    .limit(SWEEP_BATCH);

  if (error) return { swept: 0, warmed: false };
  if (!data || data.length === 0) return { swept: 0, warmed: true };

  const now = new Date().toISOString();
  const toInvoke: string[] = [];
  let swept = 0;

  for (const job of data) {
    const attempts = job.attempt_count ?? 0;

    if (attempts >= MAX_ATTEMPTS) {
      const { error: giveUpError } = await supabase
        .from("extraction_jobs")
        .update({
          status: "failed",
          error: `Extraction did not finish after ${MAX_ATTEMPTS} attempts. Retry it, or enter the details by hand.`,
          finished_at: now,
        })
        .eq("id", job.id);
      if (!giveUpError) swept += 1;
      continue;
    }

    const { error: requeueError } = await supabase
      .from("extraction_jobs")
      .update({
        status: "queued",
        attempt_count: attempts + 1,
        started_at: null,
        error: null,
      })
      .eq("id", job.id);
    if (requeueError) continue;

    swept += 1;
    toInvoke.push(job.id);
  }

  // Dispatch after the response: each invocation hangs up on the worker after
  // a couple of seconds, and the cron has nothing to learn from the replies.
  if (toInvoke.length > 0) {
    after(async () => {
      await Promise.allSettled(
        toInvoke.map((jobId) =>
          invokeEdgeFunction(EXTRACTION_FUNCTION, { jobId }),
        ),
      );
    });
  }

  return { swept, warmed: true };
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (
    !process.env.CRON_SECRET ||
    authHeader !== `Bearer ${process.env.CRON_SECRET}`
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { swept, warmed } = await sweepExtractionJobs();

  return NextResponse.json({
    warmed,
    materialized: 0,
    reminders: 0,
    sweptJobs: swept,
    demoReset: false,
    note: "duties 2, 3 and 5 land with M5/M7",
  });
}
