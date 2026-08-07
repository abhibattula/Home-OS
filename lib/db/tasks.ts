"use server";
/**
 * Task server actions (T061, FR-024) — the caller's RLS-scoped client
 * throughout.
 *
 * Three things this module deliberately does NOT do:
 *
 *   1. **It does not decide who may edit what.** `tasks` has four policies and
 *      a guard trigger (0005): owner|manager manage a property's tasks, an
 *      assignee may only ever change `completed_at`, and a personal task
 *      (`property_id is null`) belongs to its creator. Every write below is
 *      written as if the caller could do anything, and a refusal comes back as
 *      42501 or as zero rows — which is then turned into a sentence.
 *   2. **It never writes `source`.** Provenance is the cron's to claim: a task
 *      the app creates is `manual`, always, so nothing typed into a dialog can
 *      pretend to have come from a maintenance schedule (and then collide with
 *      the partial unique index that keeps materialization exactly-once).
 *   3. **It does not re-derive the buckets.** Overdue/today/this-week is pure
 *      and lives in lib/utils/tasks.ts, so the page and the tests agree.
 *
 * The one piece of real behaviour here is what completing a *repeating* task
 * does: it stamps the finished one and writes the next occurrence. Without
 * that, `tasks.recurrence` would be a field the form collects and nothing ever
 * reads — the daily materializer only walks `maintenance_schedules` and
 * recurring expenses (T059), never tasks.
 */
import { revalidatePath } from "next/cache";

import type { Tables } from "@/lib/db";
import {
  isSupabaseConfigured,
  SUPABASE_NOT_CONFIGURED_MESSAGE,
} from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { stepRecurrence } from "@/lib/utils/dates";
import {
  formOptionalString,
  formString,
  withFormErrors,
  type ActionState,
} from "@/lib/utils/form";
import { taskCreate, taskUpdate } from "@/lib/validators/task";

/** A task with the two names its row needs to render, resolved by the join. */
export interface TaskWithLinks extends Tables<"tasks"> {
  property: Pick<Tables<"properties">, "id" | "name"> | null;
  assignee: Pick<Tables<"profiles">, "id" | "full_name" | "email"> | null;
}

/**
 * How many tasks one page load reads. A demo-scale list is far below this; a
 * hoarder's would lose the far future rather than issue a paginated query on
 * every render (Constitution P4 — free-tier discipline).
 */
const TASK_SCAN_LIMIT = 500;

const SELECT =
  "*, property:properties(id, name), assignee:profiles!assigned_to(id, full_name, email)";

const NO_ACCESS =
  "You do not have permission to change that task. Ask an owner or manager.";

const ASSIGNEE_ONLY =
  "You can tick this task off, but only an owner or manager can edit it.";

function revalidateTasks(propertyId?: string | null): void {
  revalidatePath("/tasks");
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
  if (propertyId) revalidatePath(`/properties/${propertyId}`);
}

/**
 * A one-off task carries no recurrence date, whatever the form happened to
 * send — otherwise clearing "repeats" would leave a stale rule behind.
 */
function parseTaskFields(formData: FormData) {
  const repeats = formString(formData, "recurrence") || "none";
  return {
    title: formData.get("title"),
    notes: formOptionalString(formData, "notes"),
    property_id: formOptionalString(formData, "property_id"),
    assigned_to: formOptionalString(formData, "assigned_to"),
    due_on: formOptionalString(formData, "due_on"),
    recurrence: repeats,
  };
}

/** Postgres refusals, in the words the person who hit them needs. */
function refusalMessage(error: { code?: string; message?: string } | null): string {
  if (!error) return NO_ACCESS;
  if (error.code === "42501") {
    return error.message?.includes("completed_at") ? ASSIGNEE_ONLY : NO_ACCESS;
  }
  return error.message ?? NO_ACCESS;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * Every task the caller can see, across every property plus their personal
 * ones — the tasks page spans the portfolio the way the calendar does.
 *
 * No property filter is applied and none is needed: the SELECT policy already
 * answers "which tasks are mine to see", and asking for a subset here would
 * only ever be a narrowing of an answer the database already gave.
 *
 * Ordered so the useful end of a long list is the end that survives the limit:
 * open tasks first, soonest due first, undated last.
 */
export async function listTasks(options: {
  propertyId?: string | null;
  /** Completed tasks are loaded too — the page shows a "Done" group. */
  includeCompleted?: boolean;
} = {}): Promise<TaskWithLinks[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();

  let query = supabase.from("tasks").select(SELECT);
  if (options.propertyId) query = query.eq("property_id", options.propertyId);
  if (options.includeCompleted === false) query = query.is("completed_at", null);

  const { data, error } = await query
    .order("completed_at", { ascending: true, nullsFirst: true })
    .order("due_on", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(TASK_SCAN_LIMIT);
  if (error || !data) return [];
  return data as unknown as TaskWithLinks[];
}

export interface TaskAssignee {
  id: string;
  name: string;
}

/**
 * Who a task can be handed to, per property: its active members, named.
 *
 * One query for every property the dialog might offer, rather than one per
 * property as the select changes — the roster is small, and a fetch on every
 * keystroke of a dropdown is the sort of thing that makes a free-tier database
 * feel slow (Constitution P4).
 *
 * Contractors without an account are assignable to maintenance *requests*, not
 * to tasks: `tasks.assigned_to` references `profiles`.
 */
export async function listAssigneesByProperty(
  propertyIds: string[],
): Promise<Record<string, TaskAssignee[]>> {
  if (!isSupabaseConfigured() || propertyIds.length === 0) return {};
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("property_members")
    .select("property_id, user_id, profile:profiles!user_id(full_name, email)")
    .in("property_id", propertyIds)
    .eq("status", "active");
  if (error || !data) return {};

  const byProperty: Record<string, TaskAssignee[]> = {};
  const seen = new Set<string>();

  for (const row of data as unknown as Array<{
    property_id: string;
    user_id: string;
    profile: { full_name: string | null; email: string | null } | null;
  }>) {
    const key = `${row.property_id} ${row.user_id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const people = byProperty[row.property_id] ?? [];
    people.push({
      id: row.user_id,
      name:
        row.profile?.full_name?.trim() ||
        row.profile?.email?.trim() ||
        "Someone",
    });
    byProperty[row.property_id] = people;
  }

  for (const people of Object.values(byProperty)) {
    people.sort((left, right) => left.name.localeCompare(right.name));
  }
  return byProperty;
}

/**
 * `maintenance_schedules.id` → the appliance it hangs off, so a materialized
 * task can link back to what produced it. Null for a property-wide schedule
 * that names no appliance; absent when the caller cannot see the schedule.
 */
export async function listScheduleAppliances(
  scheduleIds: string[],
): Promise<Record<string, string | null>> {
  if (!isSupabaseConfigured() || scheduleIds.length === 0) return {};
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("maintenance_schedules")
    .select("id, appliance_id")
    .in("id", scheduleIds);
  if (error || !data) return {};

  const byId: Record<string, string | null> = {};
  for (const row of data) byId[row.id] = row.appliance_id;
  return byId;
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export async function createTask(formData: FormData): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const parsed = taskCreate.safeParse(parseTaskFields(formData));
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { error: "Sign in again to add that task." };

    const { error } = await supabase
      .from("tasks")
      .insert({ ...parsed.data, created_by: user.id, source: "manual" });
    if (error) return { error: refusalMessage(error) };

    revalidateTasks(parsed.data.property_id);
    return { ok: true };
  });
}

export async function updateTask(formData: FormData): Promise<ActionState> {
  return withFormErrors(async () => {
    if (!isSupabaseConfigured()) {
      return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
    }

    const parsed = taskUpdate.safeParse({
      id: formString(formData, "id"),
      ...parseTaskFields(formData),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0].message };
    }

    const { id, ...changes } = parsed.data;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("tasks")
      .update(changes)
      .eq("id", id)
      .select("id");
    if (error || !data || data.length === 0) {
      return { error: refusalMessage(error) };
    }

    revalidateTasks(changes.property_id);
    return { ok: true };
  });
}

/**
 * Tick a task off, or put it back.
 *
 * Completing a repeating task also writes the next one. That insert is
 * deliberately allowed to fail quietly: the completion has already landed, and
 * a follow-on nobody could create (an assignee completing an owner's task —
 * they may stamp `completed_at`, they may not INSERT) must not turn a finished
 * chore back into an error message.
 */
export async function toggleTaskComplete(
  formData: FormData,
): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const id = formString(formData, "id");
  if (!id) return { error: "Which task?" };
  // The checkbox sends its *current* state; absent means "it was open".
  const completing = !formString(formData, "completed");

  const supabase = await createClient();
  const { data: task } = await supabase
    .from("tasks")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (!task) return { error: "That task is no longer there." };

  const { data, error } = await supabase
    .from("tasks")
    .update({ completed_at: completing ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  if (error || !data || data.length === 0) {
    return { error: refusalMessage(error) };
  }

  if (completing) await rollForward(supabase, task);

  revalidateTasks(task.property_id);
  return { ok: true };
}

/**
 * The next occurrence of a repeating task, written when the current one is
 * ticked off. Nothing here is idempotent by index — a manual task has no
 * `source_id` to be unique on — so the guard is the state machine itself: the
 * follow-on only exists because a completion just happened, and a completion
 * only happens once per row.
 */
async function rollForward(
  supabase: Awaited<ReturnType<typeof createClient>>,
  task: Tables<"tasks">,
): Promise<void> {
  if (task.recurrence === "none" || !task.due_on) return;

  let nextDue: string | null;
  try {
    nextDue = stepRecurrence(task.due_on, task.recurrence);
  } catch {
    return;
  }
  if (!nextDue) return;

  await supabase.from("tasks").insert({
    property_id: task.property_id,
    created_by: task.created_by,
    assigned_to: task.assigned_to,
    title: task.title,
    notes: task.notes,
    due_on: nextDue,
    recurrence: task.recurrence,
    // The follow-on is a task somebody wrote, not something the cron
    // materialized — copying `source` would forge provenance and, for a
    // generated task, collide with tasks_source_idempotency_idx.
    source: "manual",
  });
}

export async function deleteTask(formData: FormData): Promise<ActionState> {
  if (!isSupabaseConfigured()) {
    return { error: SUPABASE_NOT_CONFIGURED_MESSAGE };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", formString(formData, "id"))
    .select("id, property_id");
  if (error || !data || data.length === 0) {
    return { error: refusalMessage(error) };
  }

  revalidateTasks(data[0].property_id);
  return { ok: true };
}
