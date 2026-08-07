"use server";
/**
 * Maintenance request server actions (T053, FR-014/FR-015) — the caller's
 * RLS-scoped client throughout.
 *
 * Three things about this module are deliberate:
 *
 *   1. **Creation is one INSERT.** The thread and its participants are created
 *      by triggers in 0007_maintenance_chat.sql, inside the same statement, so
 *      "request + thread + participants, atomically" is a database guarantee
 *      rather than a sequence this file hopes completes. There is no window in
 *      which a request exists with nowhere to talk about it, and no way for a
 *      future caller — the assistant's write tool, the seeder — to create one
 *      without the other.
 *   2. **Triage never blocks the response.** The request is usable the moment
 *      it lands: visible in the list, open in the thread, ready to be assigned.
 *      The model call is deferred with `after()` (same shape as the extraction
 *      dispatch in lib/db/extraction.ts) and its failure is silent — the
 *      triage card simply stays empty and offers Retry (T054).
 *   3. **Everything runs as the caller.** A tenant's triage writes back through
 *      the tenant's own client, allowed by a narrow one-shot policy on
 *      `maintenance_requests` rather than by reaching for the service role,
 *      which this project reserves for cron, the seeder, the Edge Function and
 *      invitation acceptance.
 */
import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { TRIAGE_PHOTO_LIMIT, triageMaintenanceRequest } from "@/lib/ai/triage";
import {
  isEmergency,
  priorityForUrgency,
  type TriageResult,
} from "@/lib/ai/schemas/triage";
import type { Json, Tables } from "@/lib/db";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  formOptionalString,
  formString,
  withFormErrors,
  type ActionState,
} from "@/lib/utils/form";
import {
  canTransitionRequest,
  maintenanceRequestCreate,
  maintenanceRequestUpdate,
  REQUEST_STATUS_LABELS,
} from "@/lib/validators/maintenance";

/** Same bucket as lib/utils/upload.ts; the server never guesses it. */
const BUCKET = "property-files";

/** Long enough for the model to fetch the image, short enough to be worthless. */
const PHOTO_URL_TTL_SECONDS = 300;

const NO_ACCESS =
  "You need to be a member of this property to report a maintenance issue.";

/**
 * What 0007_maintenance_chat.sql says when a caller reaches for a column that
 * is not theirs — `guard_request_workflow_columns` raises 42501, and the
 * status state machine raises 23514. Both arrive as ordinary PostgREST errors,
 * and both deserve a sentence rather than a SQLSTATE (precedent:
 * `leaseErrorMessage` in lib/db/leases.ts).
 */
const NO_WORKFLOW_ACCESS =
  "Only an owner or manager can change a request's status, priority or assignment — an assigned contractor can move their own job forward.";

function maintenanceErrorMessage(
  error: { code?: string; message: string } | null,
  fallback: string,
): string {
  if (!error) return fallback;
  if (error.code === "42501") return NO_WORKFLOW_ACCESS;
  if (error.code === "23514") {
    return "That is not a step this request can take from where it is now.";
  }
  return error.message || fallback;
}

export interface MaintenanceRequestDetail extends Tables<"maintenance_requests"> {
  unit: Pick<Tables<"units">, "id" | "name"> | null;
  room: Pick<Tables<"rooms">, "id" | "name"> | null;
}

/** `createMaintenanceRequest`'s result — the new row's id when it landed. */
export interface MaintenanceActionState extends ActionState {
  requestId?: string;
}

/**
 * What a triage attempt produced. `status` is the HTTP status the route should
 * answer with, so the contract's failure shape (502, request untouched) is
 * decided here rather than restated in the handler.
 */
export type TriageResolution =
  | { ok: true; triage: TriageResult; model: string }
  | { ok: false; status: 401 | 404 | 409 | 502 | 503; error: string };

const REQUEST_SELECT = "*, unit:units(id, name), room:rooms(id, name)";

function revalidateMaintenance(propertyId: string, requestId?: string): void {
  revalidatePath(`/properties/${propertyId}/maintenance`);
  revalidatePath(`/properties/${propertyId}`);
  revalidatePath(`/portal/${propertyId}/maintenance`);
  revalidatePath(`/portal/${propertyId}`);
  if (requestId) {
    revalidatePath(`/properties/${propertyId}/maintenance/${requestId}`);
    revalidatePath(`/portal/${propertyId}/maintenance/${requestId}`);
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * Every request the caller may see for a property, newest first. RLS does the
 * scoping: an owner sees all of them, a tenant sees their own unit's, a linked
 * contractor sees what is assigned to them, and everyone sees what they filed.
 */
export async function listMaintenanceRequests(
  propertyId: string,
): Promise<MaintenanceRequestDetail[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("maintenance_requests")
    .select(REQUEST_SELECT)
    .eq("property_id", propertyId)
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data as unknown as MaintenanceRequestDetail[];
}

/**
 * How many requests on this property are still live — the "Open items" figure
 * on the property overview. Anything not completed and not cancelled counts,
 * because that is exactly the set somebody still has to do something about.
 */
export async function countOpenMaintenanceRequests(
  propertyId: string,
): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("maintenance_requests")
    .select("id", { count: "exact", head: true })
    .eq("property_id", propertyId)
    .in("status", ["open", "assigned", "in_progress"]);
  if (error) return 0;
  return count ?? 0;
}

/** One request, or null when RLS hides it. */
export async function getMaintenanceRequest(
  requestId: string,
): Promise<MaintenanceRequestDetail | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("maintenance_requests")
    .select(REQUEST_SELECT)
    .eq("id", requestId)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as MaintenanceRequestDetail;
}

/**
 * Short-lived signed URLs for a request's photos. The bucket is private and
 * nothing in the app ever hands out a bucket path: this is the only way a
 * photo is ever read, by a person or by the model (FR-023).
 */
export async function getMaintenancePhotoUrls(
  requestId: string,
  limit = TRIAGE_PHOTO_LIMIT,
): Promise<string[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data: request } = await supabase
    .from("maintenance_requests")
    .select("photos")
    .eq("id", requestId)
    .maybeSingle();
  if (!request) return [];
  return await signPhotos(supabase, request.photos, limit);
}

async function signPhotos(
  supabase: Awaited<ReturnType<typeof createClient>>,
  paths: string[],
  limit: number,
): Promise<string[]> {
  const wanted = paths.slice(0, limit);
  if (wanted.length === 0) return [];
  const { data } = await supabase.storage
    .from(BUCKET)
    .createSignedUrls(wanted, PHOTO_URL_TTL_SECONDS);
  return (data ?? [])
    .map((entry) => entry.signedUrl)
    .filter((url): url is string => typeof url === "string" && url !== "");
}

// ---------------------------------------------------------------------------
// Submission
// ---------------------------------------------------------------------------

/**
 * File a maintenance request. One INSERT — the thread and its participants
 * come with it (see the module header) — then a deferred triage.
 *
 * Photos are already in the bucket by the time this runs: the browser uploads
 * them (lib/utils/upload.ts) and hands over the storage keys, so a phone photo
 * never travels through a server action.
 */
export async function createMaintenanceRequest(
  formData: FormData,
): Promise<MaintenanceActionState> {
  return withFormErrors<MaintenanceActionState>(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const parsed = maintenanceRequestCreate.safeParse({
      propertyId: formString(formData, "propertyId"),
      title: formData.get("title"),
      description: formData.get("description"),
      unit_id: formOptionalString(formData, "unit_id"),
      room_id: formOptionalString(formData, "room_id"),
      category: formString(formData, "category") || undefined,
      priority: formString(formData, "priority") || undefined,
      photos: formData
        .getAll("photos")
        .map((value) => String(value).trim())
        .filter((value) => value !== ""),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return { error: "Sign in again to report a maintenance issue." };
    }

    const { propertyId: property_id, ...request } = parsed.data;
    const { data, error } = await supabase
      .from("maintenance_requests")
      .insert({ ...request, property_id, created_by: user.id })
      .select("id")
      .single();
    if (error || !data) {
      return {
        error:
          error?.code === "42501"
            ? NO_ACCESS
            : (error?.message ?? "That request could not be submitted."),
      };
    }

    dispatchTriage(data.id);
    revalidateMaintenance(property_id, data.id);
    return { ok: true, requestId: data.id };
  });
}

/**
 * Ask for the triage without waiting for it. Same fire-and-forget shape as the
 * extraction dispatch: if there is no request scope to defer into, or the
 * model is unreachable, the request is still filed and still usable — the
 * triage card is simply empty until somebody retries it (Constitution P3).
 */
function dispatchTriage(requestId: string): void {
  try {
    after(async () => {
      await triageRequest(requestId);
    });
  } catch {
    // Called outside a request (a direct invocation, say). Nothing to defer
    // into, and nothing here is worth failing a submitted request over.
  }
}

// ---------------------------------------------------------------------------
// Workflow (T054) — status, assignment, and the owner's verdict on the triage
//
// None of these actions checks a role. The database does: the UPDATE policies
// admit owner|manager and the assigned party, and
// guard_request_workflow_columns() decides which columns each of them may
// actually move. What lives here is the sentence a refusal turns into, and the
// one thing SQL cannot do — pick the status an assignment implies.
// ---------------------------------------------------------------------------

/**
 * Move a request along the state machine. The reachable targets are already
 * greyed out in the UI (REQUEST_TRANSITIONS), so this check is the honest
 * second one: a stale page must not be able to post a step the database would
 * refuse and leave the user staring at a SQLSTATE.
 */
export async function updateRequestStatus(
  formData: FormData,
): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const parsed = maintenanceRequestUpdate.safeParse({
      id: formString(formData, "id"),
      status: formString(formData, "status"),
    });
    if (!parsed.success || !parsed.data.status) {
      return {
        error: parsed.success
          ? "Which status should this request move to?"
          : parsed.error.issues[0].message,
      };
    }

    const supabase = await createClient();
    const { data: current } = await supabase
      .from("maintenance_requests")
      .select("id, property_id, status")
      .eq("id", parsed.data.id)
      .maybeSingle();
    if (!current) {
      return { error: "That request is no longer available." };
    }
    if (!canTransitionRequest(current.status, parsed.data.status)) {
      return {
        error: `A ${REQUEST_STATUS_LABELS[current.status].toLowerCase()} request cannot become ${REQUEST_STATUS_LABELS[
          parsed.data.status
        ].toLowerCase()}.`,
      };
    }

    const { data, error } = await supabase
      .from("maintenance_requests")
      .update({ status: parsed.data.status })
      .eq("id", parsed.data.id)
      .select("id");
    if (error || !data || data.length === 0) {
      return {
        error: maintenanceErrorMessage(error, NO_WORKFLOW_ACCESS),
      };
    }

    revalidateMaintenance(current.property_id, parsed.data.id);
    return { ok: true };
  });
}

/**
 * Hand the work to somebody: a member of the property, a contractor from the
 * caller's own directory, or nobody. The two columns are mutually exclusive by
 * intent — a job has one owner — and the form sends one `assignee` value that
 * says which kind it is.
 *
 * Assigning an open request also moves it to `assigned`, because that is what
 * assigning it means; the seat in the conversation is the database's job
 * (seat_maintenance_assignee, 0007) and is deliberately not repeated here.
 */
export async function assignMaintenanceRequest(
  formData: FormData,
): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const assignee = formString(formData, "assignee");
    const [kind, id] = assignee.includes(":")
      ? assignee.split(":", 2)
      : ["none", ""];

    const parsed = maintenanceRequestUpdate.safeParse({
      id: formString(formData, "id"),
      assigned_member_id: kind === "member" ? id : null,
      assigned_contractor_id: kind === "contractor" ? id : null,
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const supabase = await createClient();
    const { data: current } = await supabase
      .from("maintenance_requests")
      .select("id, property_id, status")
      .eq("id", parsed.data.id)
      .maybeSingle();
    if (!current) {
      return { error: "That request is no longer available." };
    }

    const assigning =
      parsed.data.assigned_member_id !== null ||
      parsed.data.assigned_contractor_id !== null;

    const { data, error } = await supabase
      .from("maintenance_requests")
      .update({
        assigned_member_id: parsed.data.assigned_member_id,
        assigned_contractor_id: parsed.data.assigned_contractor_id,
        ...(assigning && current.status === "open"
          ? { status: "assigned" as const }
          : {}),
      })
      .eq("id", parsed.data.id)
      .select("id");
    if (error || !data || data.length === 0) {
      return { error: maintenanceErrorMessage(error, NO_WORKFLOW_ACCESS) };
    }

    revalidateMaintenance(current.property_id, parsed.data.id);
    return { ok: true };
  });
}

/**
 * Accept or override what the model suggested. The triage payload itself is
 * left exactly as it was written — it is a record of what the model said, and
 * the owner's verdict lives in `category` and `priority`, which are the two
 * columns the rest of the app actually reads.
 */
export async function classifyMaintenanceRequest(
  formData: FormData,
): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const parsed = maintenanceRequestUpdate.safeParse({
      id: formString(formData, "id"),
      category: formString(formData, "category"),
      priority: formString(formData, "priority"),
    });
    if (!parsed.success || !parsed.data.category || !parsed.data.priority) {
      return {
        error: parsed.success
          ? "Pick a kind of problem and how urgent it is."
          : parsed.error.issues[0].message,
      };
    }

    const supabase = await createClient();
    const { data, error } = await supabase
      .from("maintenance_requests")
      .update({
        category: parsed.data.category,
        priority: parsed.data.priority,
      })
      .eq("id", parsed.data.id)
      .select("id, property_id")
      .maybeSingle();
    if (error || !data) {
      return { error: maintenanceErrorMessage(error, NO_WORKFLOW_ACCESS) };
    }

    revalidateMaintenance(data.property_id, data.id);
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Triage (T052) — shared by POST /api/ai/triage and the dispatch above
// ---------------------------------------------------------------------------

/**
 * Read the request through the caller's RLS client, show the model the
 * description and up to three photos, and write the parsed result back as
 * owner-overridable defaults.
 *
 * Every failure leaves the request exactly as it was. A model or parse failure
 * is a 502; a request the caller cannot see is a 404 (indistinguishable from
 * one that does not exist, which is the point); a request somebody has already
 * triaged or assigned is a 409, because re-triaging would overwrite a decision
 * a human has since made.
 */
export async function triageRequest(
  requestId: string,
): Promise<TriageResolution> {
  if (!isSupabaseConfigured()) {
    return { ok: false, status: 503, error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const { data: request } = await supabase
    .from("maintenance_requests")
    .select(REQUEST_SELECT)
    .eq("id", requestId)
    .maybeSingle();
  if (!request) {
    return { ok: false, status: 404, error: "No such maintenance request." };
  }

  const detail = request as unknown as MaintenanceRequestDetail;
  const photoUrls = await signPhotos(
    supabase,
    detail.photos,
    TRIAGE_PHOTO_LIMIT,
  );

  let outcome;
  try {
    outcome = await triageMaintenanceRequest({
      title: detail.title,
      description: detail.description,
      location: detail.unit?.name ?? detail.room?.name ?? null,
      photoUrls,
    });
  } catch (thrown) {
    return {
      ok: false,
      status: 502,
      error:
        thrown instanceof Error
          ? thrown.message
          : "That request could not be triaged right now.",
    };
  }

  const { data: saved, error } = await supabase
    .from("maintenance_requests")
    .update({
      ai_triage: outcome.triage as unknown as Json,
      category: outcome.triage.category,
      priority: priorityForUrgency(outcome.triage.urgency),
    })
    .eq("id", requestId)
    .select("id");

  if (error) {
    return { ok: false, status: 502, error: error.message };
  }
  if (!saved || saved.length === 0) {
    // The UPDATE policy filtered the row away: it already carries a triage, or
    // an owner has assigned it since. Both mean a human is ahead of the model.
    return {
      ok: false,
      status: 409,
      error: "That request has already been triaged or picked up.",
    };
  }

  if (isEmergency(outcome.triage.urgency)) {
    await notifyEmergency(supabase, detail, outcome.triage);
  }

  revalidateMaintenance(detail.property_id, requestId);
  return { ok: true, triage: outcome.triage, model: outcome.model };
}

/**
 * Emergency urgency notifies the people who can act on it — everyone seated in
 * the request's thread except the person who reported it, which is exactly the
 * property's owners and managers (0007 seats them when the request is created).
 * The thread roster is the recipient list precisely because a tenant can read
 * it and cannot read `property_members`.
 *
 * TODO(T058): `notifications` arrives with 0008_calendar_notify.sql, and the
 * insert may also need to move behind the `notify()` helper — a tenant writing
 * a row addressed to their landlord will not survive that table's own
 * user-scoped policy. Until then every failure here is swallowed: an emergency
 * that cannot be announced must still be an emergency that was recorded.
 */
async function notifyEmergency(
  supabase: Awaited<ReturnType<typeof createClient>>,
  request: MaintenanceRequestDetail,
  triage: TriageResult,
): Promise<void> {
  try {
    const { data: participants } = await supabase
      .from("thread_participants")
      .select("user_id")
      .eq("thread_id", request.thread_id)
      .neq("user_id", request.created_by);
    if (!participants || participants.length === 0) return;

    const rows = participants.map((participant) => ({
      user_id: participant.user_id,
      property_id: request.property_id,
      type: "maintenance_emergency",
      title: `Emergency: ${request.title}`,
      body: triage.likely_cause,
      link_path: `/properties/${request.property_id}/maintenance/${request.id}`,
    }));

    // `notifications` is not in the generated types yet (it lands in M5), so
    // the call is made through a deliberately loose handle rather than a cast
    // that would pretend the table exists.
    const pending = supabase as unknown as {
      from: (table: string) => {
        insert: (values: unknown) => PromiseLike<{ error: unknown }>;
      };
    };
    await pending.from("notifications").insert(rows);
  } catch {
    // Table missing (M5 has not landed) or the insert was refused. Either way
    // the triage itself succeeded and the request is correctly marked urgent.
  }
}
