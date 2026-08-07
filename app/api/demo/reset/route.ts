import { NextResponse } from "next/server";

import { resetDemoWorld } from "@/lib/db/demo-reset";
import { isSupabaseAdminConfigured } from "@/lib/supabase/config";

/**
 * POST /api/demo/reset — cron guard (contracts/api-routes.md §POST /api/demo/reset).
 *
 * Rebuilds the demo world: delete everything marked `is_demo`, purge the demo
 * storage prefix, reseed with every date relative to now. Idempotent — a second
 * invocation yields no duplicates, because the first thing a reset does is
 * remove what the last one left.
 *
 * Same guard as the daily cron: a bearer `CRON_SECRET`. This endpoint wields
 * the service role and deletes rows, so it is emphatically not public — the
 * public half of demo mode is POST /api/demo/login.
 *
 * Node runtime, and a minute of it: the seeder uses `node:zlib` and
 * `node:fs` (the fixture PDFs), and writes a thousand-odd rows plus a dozen
 * storage objects.
 */
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (
    !process.env.CRON_SECRET ||
    authHeader !== `Bearer ${process.env.CRON_SECRET}`
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "The Supabase service role is not configured on this deployment — nothing ran.",
      },
      { status: 503 },
    );
  }

  try {
    const summary = await resetDemoWorld();
    return NextResponse.json({
      ok: true,
      purged: {
        properties: summary.properties,
        users: summary.users,
        objects: summary.objects,
      },
      seeded: {
        files: summary.seeded.files,
        rows: summary.seeded.rows,
        totalRows: summary.seeded.totalRows,
        seededAt: summary.seeded.seededAt,
      },
      warnings: summary.warnings,
      durationMs: summary.durationMs,
    });
  } catch (error) {
    // The seeder names the step it died on; pass that through verbatim rather
    // than flattening it to "reset failed".
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Demo reset failed.",
      },
      { status: 500 },
    );
  }
}
