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

import { warrantyCoverageNotes } from "@/lib/ai/review";
import type { Enums, Tables } from "@/lib/db";
import { createDocument, type DocumentActionState } from "@/lib/db/documents";
import { invokeEdgeFunction } from "@/lib/supabase/admin";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  formBoolean,
  formOptionalCents,
  formOptionalNumber,
  formOptionalString,
  formString,
  withFormErrors,
  type ActionState,
} from "@/lib/utils/form";
import { warrantyCreate, warrantyUpdate } from "@/lib/validators/appliance";
import { leaseUpdate } from "@/lib/validators/lease";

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

// ---------------------------------------------------------------------------
// Reads for the review screens (T046)
// ---------------------------------------------------------------------------

/** A job with the document it read — what the review screen renders around. */
export interface ReviewJob extends Tables<"extraction_jobs"> {
  document: Pick<
    Tables<"documents">,
    "id" | "title" | "property_id" | "category"
  > | null;
}

/** One row of the "which document?" picker on a review screen. */
export interface JobSummary {
  id: string;
  document_id: string;
  document_title: string;
  job_type: Enums<"job_type">;
  status: Enums<"job_status">;
  created_at: string;
}

const REVIEW_JOB_SELECT =
  "*, document:documents(id, title, property_id, category)";

/** One job plus its document, or null when RLS hides either. */
export async function getReviewJob(jobId: string): Promise<ReviewJob | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("extraction_jobs")
    .select(REVIEW_JOB_SELECT)
    .eq("id", jobId)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as ReviewJob;
}

/**
 * Every extraction job over this property's documents, newest first.
 *
 * Two queries rather than an embedded filter: jobs carry no `property_id`, so
 * the visible documents are fetched first and the jobs are looked up against
 * them. RLS filters both halves, and a document the caller cannot see
 * contributes no ids to the second query.
 */
export async function listJobsForProperty(
  propertyId: string,
  jobType?: Enums<"job_type">,
): Promise<JobSummary[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();

  const { data: documents } = await supabase
    .from("documents")
    .select("id, title")
    .eq("property_id", propertyId);
  if (!documents || documents.length === 0) return [];

  const titles = new Map(documents.map((document) => [document.id, document.title]));
  let query = supabase
    .from("extraction_jobs")
    .select("id, document_id, job_type, status, created_at")
    .in("document_id", [...titles.keys()])
    .order("created_at", { ascending: false });
  if (jobType) query = query.eq("job_type", jobType);

  const { data: jobs, error } = await query;
  if (error || !jobs) return [];

  return jobs.map((job) => ({
    ...job,
    document_title: titles.get(job.document_id) ?? "Document",
  }));
}

/** Every read of one document, newest first. RLS follows the document. */
export async function listJobsForDocument(
  documentId: string,
): Promise<Tables<"extraction_jobs">[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("extraction_jobs")
    .select("*")
    .eq("document_id", documentId)
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data;
}

// ---------------------------------------------------------------------------
// Acceptance — the human-in-the-loop step (Constitution P3)
// ---------------------------------------------------------------------------

/**
 * A blank field means "leave this column alone", not "write a zero". The
 * reviewer who cannot find the notice period in the PDF should be able to
 * accept the rest without flattening what the lease already says.
 */
function leaseChangesFrom(formData: FormData): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  const put = (key: string, value: unknown) => {
    if (value !== null) changes[key] = value;
  };

  put("start_date", formOptionalString(formData, "start_date"));
  put("end_date", formOptionalString(formData, "end_date"));
  put("rent_amount_cents", formOptionalCents(formData, "rent_amount", "Rent"));
  put("rent_due_day", formOptionalNumber(formData, "rent_due_day", "Rent due day"));
  put("deposit_cents", formOptionalCents(formData, "deposit", "Deposit"));
  put("late_fee_cents", formOptionalCents(formData, "late_fee", "Late fee"));
  put(
    "late_fee_grace_days",
    formOptionalNumber(formData, "late_fee_grace_days", "Grace period"),
  );
  put(
    "notice_period_days",
    formOptionalNumber(formData, "notice_period_days", "Notice period"),
  );

  changes.policies = {
    pets_allowed: formBoolean(formData, "pets_allowed"),
    smoking_allowed: formBoolean(formData, "smoking_allowed"),
    utilities_included: formData.get("utilities_included"),
    notes: formData.get("policy_notes"),
  };

  return changes;
}

/**
 * Copy the reviewed lease terms onto the lease and stamp the job that
 * suggested them.
 *
 * This — not the worker — is the only thing that ever writes an extracted
 * value into a lease. The values come from the form, so a corrected number
 * beats whatever the model read, and `extraction_job_id` records which run the
 * accepted terms came from.
 */
export async function acceptLeaseExtraction(
  formData: FormData,
): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const propertyId = formString(formData, "propertyId");
    const jobId = formString(formData, "jobId");
    const parsed = leaseUpdate.safeParse({
      id: formString(formData, "leaseId"),
      ...leaseChangesFrom(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    // `unitId` and `tenants` belong to the lease dialog, not to acceptance:
    // this screen reviews terms, and never moves a lease or rewrites its
    // occupants.
    const { id, unitId, tenants, ...changes } = parsed.data;
    void unitId;
    void tenants;

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("leases")
      .update({ ...changes, extraction_job_id: jobId || null })
      .eq("id", id)
      .select("id");
    if (error || !data || data.length === 0) {
      return {
        error:
          error?.code === "42501"
            ? "You need owner or manager access to accept these terms."
            : (error?.message ?? "Those terms could not be saved."),
      };
    }

    revalidatePath(`/properties/${propertyId}/leases`);
    revalidatePath(`/properties/${propertyId}/leases/${id}`);
    revalidatePath(`/portal/${propertyId}/lease`);
    return { ok: true };
  });
}

/**
 * Create (or update) the warranty a reviewed extraction describes.
 *
 * Warranties hang off appliances, so acceptance names the appliance rather
 * than the warranty: pass `warrantyId` to replace an existing policy, or leave
 * it blank to file a new one alongside whatever is already there.
 */
export async function acceptWarrantyExtraction(
  formData: FormData,
): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const propertyId = formString(formData, "propertyId");
    const applianceId = formString(formData, "applianceId");
    const warrantyId = formString(formData, "warrantyId");
    const jobId = formString(formData, "jobId");
    const documentId = formOptionalString(formData, "documentId");

    const fields = {
      provider: formString(formData, "provider"),
      policy_number: formOptionalString(formData, "policy_number"),
      starts_on: formOptionalString(formData, "starts_on"),
      expires_on: formOptionalString(formData, "expires_on"),
      document_id: documentId,
      coverage: {
        notes: warrantyCoverageNotes({
          coverage_items: formString(formData, "coverage_items"),
          exclusions: formString(formData, "exclusions"),
          claim_phone: formString(formData, "claim_phone"),
          claim_url: formString(formData, "claim_url"),
        }),
      },
    };

    const parsed = warrantyId
      ? warrantyUpdate.safeParse({ id: warrantyId, ...fields })
      : warrantyCreate.safeParse({ applianceId, ...fields });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const supabase = await createClient();
    const stamped = { extraction_job_id: jobId || null };

    if ("id" in parsed.data) {
      const { id, ...changes } = parsed.data;
      const { data, error } = await supabase
        .from("warranties")
        .update({ ...changes, ...stamped })
        .eq("id", id)
        .select("id");
      if (error || !data || data.length === 0) {
        return {
          error:
            error?.message ??
            "You need owner or manager access to accept this warranty.",
        };
      }
    } else {
      const { applianceId: appliance_id, ...warranty } = parsed.data;
      const { error } = await supabase
        .from("warranties")
        .insert({ ...warranty, ...stamped, appliance_id });
      if (error) {
        return {
          error:
            error.code === "42501"
              ? "You need owner or manager access to accept this warranty."
              : error.message,
        };
      }
    }

    revalidatePath(`/properties/${propertyId}/appliances`);
    revalidatePath(`/properties/${propertyId}/appliances/${applianceId}`);
    return { ok: true };
  });
}
