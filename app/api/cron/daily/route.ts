import { NextResponse } from "next/server";

/**
 * GET /api/cron/daily — Vercel Cron entry point (cron guard).
 *
 * M0 skeleton. The full contract (contracts/api-routes.md) runs, in order:
 * (1) keep-warm DB ping, (2) recurrence materializer (M5), (3) reminder
 * generation (M5), (4) extraction-job sweep (M3), (5) demo reset (M7).
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (
    !process.env.CRON_SECRET ||
    authHeader !== `Bearer ${process.env.CRON_SECRET}`
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return NextResponse.json({
    warmed: false,
    materialized: 0,
    reminders: 0,
    sweptJobs: 0,
    demoReset: false,
    note: "skeleton",
  });
}
