import { NextResponse, type NextRequest } from "next/server";

import { answerDocumentQuestion } from "@/lib/ai/qa";
import { getDocument } from "@/lib/db/documents";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { documentQuestion } from "@/lib/validators/document";

/**
 * POST /api/documents/[id]/qa — session guard (contracts/api-routes.md).
 *
 * Request: `{ question: string }`. Response 200: `{ answer, grounded, model }`;
 * 404 when the caller cannot see the document.
 *
 * Two rules, both load-bearing:
 *
 *   1. **The read goes through the caller's RLS-scoped client.** A document a
 *      tenant may not see returns 404 here for exactly the same reason its
 *      page does — the policy, not a check in this file (Constitution P1).
 *      404 rather than 403 on purpose: "no such document" is the honest answer
 *      when the row is invisible to you.
 *   2. **The answer is grounded in that document alone** — `extracted_text`
 *      plus `ai_summary`, nothing else, and the "not in this document"
 *      sentence when the text does not say (contracts/ai-schemas.md §Doc Q&A).
 *
 * A model failure is a 502 and changes nothing: the document, its summary and
 * its extraction are untouched, and the box can simply be asked again.
 */
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: SUPABASE_NOT_CONFIGURED_MESSAGE },
      { status: 503 },
    );
  }

  const { id } = await context.params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON." }, { status: 400 });
  }

  const parsed = documentQuestion.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }

  // RLS decides. An invisible document is indistinguishable from one that
  // does not exist, which is the point.
  const document = await getDocument(id);
  if (!document) {
    return NextResponse.json({ error: "No such document." }, { status: 404 });
  }

  try {
    const result = await answerDocumentQuestion({
      title: document.title,
      extractedText: document.extracted_text,
      aiSummary: document.ai_summary,
      question: parsed.data.question,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (thrown) {
    const message =
      thrown instanceof Error
        ? thrown.message
        : "The question could not be answered right now.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
