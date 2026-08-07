import { NextResponse, type NextRequest } from "next/server";

import { getExpenseReport } from "@/lib/db/expenses";
import { getMembershipForProperty, MANAGEMENT_ROLES } from "@/lib/db/memberships";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { toCsv } from "@/lib/utils/csv";
import { expenseCsvRows, resolveReportRange } from "@/lib/utils/reports";

/**
 * GET /api/export/expenses — session guard (contracts/api-routes.md).
 *
 * Query: `propertyId`, plus `from`/`to` (or `period`) resolved by exactly the
 * same helper the report screen uses, so a download always covers the period
 * that was on screen. Rows come through the caller's RLS-scoped client and the
 * totals row is built by `expenseCsvRows` from the same aggregate the screen
 * renders — the contract's "totals match the reports screen exactly" is
 * therefore structural, not something to keep in sync by hand.
 *
 * The books are owner|manager only, so a portal member gets 403 rather than a
 * technically-correct empty file: silence would read like a bug.
 */
export const dynamic = "force-dynamic";

function fileName(from: string | null, to: string | null): string {
  const span = from || to ? `${from ?? "start"}_${to ?? "today"}` : "all-time";
  return `homeos-expenses-${span}.csv`;
}

export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: SUPABASE_NOT_CONFIGURED_MESSAGE },
      { status: 503 },
    );
  }

  const params = request.nextUrl.searchParams;
  const propertyId = params.get("propertyId");
  if (!propertyId) {
    return NextResponse.json(
      { error: "propertyId is required" },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const membership = await getMembershipForProperty(supabase, user.id, propertyId);
  if (!membership || !MANAGEMENT_ROLES.includes(membership.role)) {
    return NextResponse.json(
      { error: "You do not have access to this property's books." },
      { status: 403 },
    );
  }

  const range = resolveReportRange({
    period: params.get("period"),
    from: params.get("from"),
    to: params.get("to"),
  });
  const { rows, summary } = await getExpenseReport(propertyId, range);

  return new NextResponse(toCsv(expenseCsvRows(rows, summary)), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName(range.from, range.to)}"`,
      "Cache-Control": "no-store",
    },
  });
}
