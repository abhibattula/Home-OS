"use server";
/**
 * Extraction job orchestration (T045, FR-011).
 *
 * Three moving parts and a rule about each:
 *
 *   1. **Enqueue** happens on the caller's RLS-scoped client, so only an owner
 *      or manager of the document's property can create a job — the policy in
 *      0006_jobs.sql decides, not this file.
 *   2. **Invocation** is fire-and-forget through `invokeEdgeFunction`, the one
 *      place allowed to hold the service-role key. We never wait for the
 *      extraction: the job row is the progress bar, and the review UI watches
 *      it over Realtime.
 *   3. **Failure is quiet.** If the job cannot be created or the worker cannot
 *      be reached, the upload still succeeds — the document is filed, readable
 *      and shareable, just not summarised (Constitution P3: AI degrades, the
 *      product does not). A job that never got invoked is picked up by the
 *      daily cron sweep within ten minutes.
 */
import { revalidatePath } from "next/cache";
import { after } from "next/server";

import type { Enums, Tables } from "@/lib/db";
import { createDocument, type DocumentActionState } from "@/lib/db/documents";
import { invokeEdgeFunction } from "@/lib/supabase/admin";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { formString, type ActionState } from "@/lib/utils/form";

/** Edge Function name — supabase/functions/process-extraction-job. */
const EXTRACTION_FUNCTION = "process-extraction-job";

export interface ExtractionActionState extends DocumentActionState {
  /** Set when a job was enqueued; absent when nothing was queued or it failed. */
  jobId?: string;
  jobType?: Enums<"job_type">;
}

/**
 * Which job a freshly uploaded file deserves, or null for "none".
 *
 * Only PDFs: the worker sends a PDF document block to the model, and an image
 * would need a different content block and a different prompt. Photos and
 * receipts therefore file silently, exactly as they did before this milestone.
 */
function extractionJobTypeFor(
  mimeType: string,
  category: string,
): Enums<"job_type"> | null {
  if (mimeType !== "application/pdf") return null;
  if (category === "lease") return "lease_extraction";
  if (category === "warranty") return "warranty_extraction";
  return "doc_summary";
}

/** Ask the worker to pick a job up, without waiting for it to finish. */
function dispatch(jobId: string): void {
  try {
    after(async () => {
      await invokeEdgeFunction(EXTRACTION_FUNCTION, { jobId });
    });
  } catch {
    // No request scope to defer into (a direct call outside a request, say).
    // The job stays queued and the cron sweep invokes it.
  }
}

/**
 * Upload path: record the document, then queue the matching extraction.
 *
 * The insert is the RLS-checked step and comes first, so a caller who may not
 * file documents here never gets as far as creating a job. A tenant filing a
 * receipt passes step one and is refused step two by the jobs policy — which
 * is why the enqueue result is folded in rather than surfaced as an error.
 */
export async function createDocumentWithExtraction(
  formData: FormData,
): Promise<ExtractionActionState> {
  const created = await createDocument(formData);
  if (!created.ok || !created.documentId) return created;

  const jobType = extractionJobTypeFor(
    formString(formData, "mime_type"),
    formString(formData, "category"),
  );
  if (!jobType) return created;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("extraction_jobs")
    .insert({ document_id: created.documentId, job_type: jobType })
    .select("id")
    .maybeSingle();

  if (error || !data) return created;

  dispatch(data.id);
  return { ...created, jobId: data.id, jobType };
}

/**
 * Re-queue a failed job — the Retry button on the review screen.
 *
 * Everything that makes this safe lives in the database: the UPDATE policy
 * only matches a `failed` row owned by an owner|manager, and the guard trigger
 * limits the update to the status column (clearing the error and handing back
 * the three attempts the sweep budgets). All this action sends is the status.
 */
export async function retryExtraction(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const jobId = formString(formData, "jobId");
  if (jobId === "") return { error: "Which extraction should be retried?" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("extraction_jobs")
    .update({ status: "queued" })
    .eq("id", jobId)
    .select("id, document_id")
    .maybeSingle();

  if (error || !data) {
    return {
      error:
        error?.message ??
        "That extraction cannot be retried — it is not a failed job you manage.",
    };
  }

  dispatch(data.id);

  const propertyId = formString(formData, "propertyId");
  if (propertyId !== "") {
    revalidatePath(`/properties/${propertyId}/documents`);
    revalidatePath(`/properties/${propertyId}/documents/${data.document_id}`);
  }

  return { ok: true };
}

/** One job, or null when RLS hides it (it follows its document's visibility). */
export async function getJob(
  jobId: string,
): Promise<Tables<"extraction_jobs"> | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("extraction_jobs")
    .select("*")
    .eq("id", jobId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}
