import { NextResponse, after } from "next/server";

import { hasDemoWorld, resetDemoWorld } from "@/lib/db/demo-reset";
import { insertOnce } from "@/lib/db/insert-once";
import { notifyMany, type NotifyEntry } from "@/lib/db/notifications";
import type { Enums, TablesInsert } from "@/lib/db";
import { createAdminClient, invokeEdgeFunction } from "@/lib/supabase/admin";
import { isSupabaseAdminConfigured } from "@/lib/supabase/config";
import { chunk, unique } from "@/lib/utils/collections";
import { addDays, daysBetween, todayIso } from "@/lib/utils/dates";
import {
  applianceLifespanEndsOn,
  leaseRenewalMilestone,
  occurrencesDue,
  rentReminderDate,
  WARRANTY_LEAD_DAYS,
} from "@/lib/utils/schedule";

/**
 * GET /api/cron/daily — Vercel Cron entry point (cron guard).
 *
 * The full contract (contracts/api-routes.md) runs, in order: (1) keep-warm
 * DB ping, (2) recurrence materializer (M5), (3) reminder generation (M5),
 * (4) extraction-job sweep (M3), (5) demo reset (M7).
 *
 * Everything here runs on the service role, which is the one place in HomeOS
 * where that is the right answer: the cron acts for nobody, so there is no
 * `auth.uid()` for RLS to scope it by, and the rows it writes are addressed to
 * users who are not making a request (data-model.md §RLS #5).
 *
 * TWO PROPERTIES THE WHOLE FILE IS BUILT AROUND:
 *
 *   * **Exactly once, with catch-up.** A machine that was asleep for three
 *     weeks owes three weeks of occurrences, each exactly once. The dates come
 *     from pure functions over the stored cursor (lib/utils/schedule.ts), the
 *     uniqueness comes from partial indexes in the database, and the cursor is
 *     only advanced *after* the rows it implies have landed — so a crash
 *     between the two costs a repeat attempt, never a lost occurrence.
 *   * **No duty can fail another.** Each is awaited separately and swallows
 *     its own errors: a warranty query that times out must not stop the
 *     extraction sweep, and a reminder that cannot be written must not roll
 *     back the tasks that were materialized before it.
 */

/**
 * Duty 5 tears the demo world down and rebuilds it — a dozen storage uploads
 * and a thousand-odd rows — which does not fit in Vercel's 10s default. Sixty
 * seconds is the Hobby ceiling and the honest number: the first four duties
 * are quick, and the reset is allowed to take as long as it takes rather than
 * being cut off half-way through a rebuild.
 */
export const maxDuration = 60;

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

/**
 * Ceilings on a single run.
 *
 * The materializer takes the oldest cursors first and is capped per item as
 * well (MAX_CATCH_UP_OCCURRENCES), so a backlog drains deterministically over
 * successive nights rather than being dropped: what is left undone is still
 * due tomorrow.
 *
 * The reminder scans have no such cursor — they are "everything active right
 * now" — so their ceiling is PostgREST's own `max_rows` (1000, config.toml).
 * A portfolio past a thousand active leases would need this pass paginated;
 * saying so here is more honest than a smaller number that silently starves
 * the tail of the table.
 */
const MATERIALIZE_BATCH = 200;
const REMINDER_BATCH = 1000;

type AdminClient = ReturnType<typeof createAdminClient>;

/** Property members the cron cares about, loaded once per duty. */
interface ActiveMember {
  property_id: string;
  user_id: string;
  role: Enums<"member_role">;
  unit_id: string | null;
}

/**
 * Every active membership of the given properties. The cron needs both halves
 * of it: who owns the property (a materialized task needs a `created_by`) and
 * who to tell (a rent reminder goes to the landlord AND the tenant of that
 * unit).
 */
async function loadActiveMembers(
  supabase: AdminClient,
  propertyIds: string[],
): Promise<ActiveMember[]> {
  if (propertyIds.length === 0) return [];

  const members: ActiveMember[] = [];
  for (const batch of chunk(propertyIds)) {
    const { data, error } = await supabase
      .from("property_members")
      .select("property_id, user_id, role, unit_id")
      .in("property_id", batch)
      .eq("status", "active");
    if (error || !data) continue;
    members.push(...data);
  }
  return members;
}

/**
 * Who a generated task belongs to. `tasks.created_by` is NOT NULL and the
 * cron is nobody, so the property's owner stands in — a manager if there is no
 * owner, and nothing at all if the property has neither, in which case the
 * schedule is left alone rather than given to an arbitrary member.
 */
function stewardByProperty(members: ActiveMember[]): Map<string, string> {
  const owners = new Map<string, string>();
  const managers = new Map<string, string>();
  for (const member of members) {
    if (member.role === "owner" && !owners.has(member.property_id)) {
      owners.set(member.property_id, member.user_id);
    } else if (member.role === "manager" && !managers.has(member.property_id)) {
      managers.set(member.property_id, member.user_id);
    }
  }
  const stewards = new Map<string, string>(managers);
  for (const [propertyId, userId] of owners) stewards.set(propertyId, userId);
  return stewards;
}

function landlordsOf(members: ActiveMember[], propertyId: string): ActiveMember[] {
  return members.filter(
    (member) =>
      member.property_id === propertyId &&
      (member.role === "owner" || member.role === "manager"),
  );
}

function tenantsOfUnit(
  members: ActiveMember[],
  propertyId: string,
  unitId: string,
): ActiveMember[] {
  return members.filter(
    (member) =>
      member.property_id === propertyId &&
      member.role === "tenant" &&
      member.unit_id === unitId,
  );
}

// ---------------------------------------------------------------------------
// Duty 2 — the materializer
// ---------------------------------------------------------------------------

/**
 * Recurring upkeep becomes real tasks.
 *
 * The idempotency guarantee is the partial unique index on
 * `tasks (source, source_id, due_on)` (0005), not this code: the pre-filter
 * below is an optimisation that keeps the ordinary "nothing new tonight" run
 * to a single read, and `insertOnce` is what stops a genuine collision from
 * aborting the batch.
 *
 * Ordering matters. The task is written first and the schedule's cursor moved
 * afterwards, and only for schedules whose tasks were actually accepted. The
 * other order would lose an occurrence the first time a write failed; this one
 * merely repeats an attempt that the index then refuses.
 */
async function materializeSchedules(
  supabase: AdminClient,
  today: string,
): Promise<number> {
  const { data: schedules, error } = await supabase
    .from("maintenance_schedules")
    .select("id, property_id, title, recurrence, next_due_on")
    // A schedule with no recurrence has no NEXT occurrence, so its cursor can
    // never move past today — it would sit at the head of this oldest-first
    // batch forever and eventually starve the schedules that do recur. A
    // one-off job is a task, not a schedule; it still shows on the calendar
    // (the view does not filter recurrence), it simply is not materialized.
    .neq("recurrence", "none")
    .lte("next_due_on", today)
    .order("next_due_on", { ascending: true })
    .limit(MATERIALIZE_BATCH);
  if (error || !schedules || schedules.length === 0) return 0;

  const members = await loadActiveMembers(
    supabase,
    unique(schedules.map((schedule) => schedule.property_id)),
  );
  const stewards = stewardByProperty(members);

  const rows: TablesInsert<"tasks">[] = [];
  const advances = new Map<string, string>();

  for (const schedule of schedules) {
    const steward = stewards.get(schedule.property_id);
    if (!steward) continue;

    let due;
    try {
      due = occurrencesDue(
        { nextDueOn: schedule.next_due_on, recurrence: schedule.recurrence },
        today,
      );
    } catch {
      // A malformed date on one schedule is one bad row, not a failed run.
      continue;
    }

    for (const dueOn of due.occurrences) {
      rows.push({
        property_id: schedule.property_id,
        created_by: steward,
        title: schedule.title,
        due_on: dueOn,
        source: "schedule",
        source_id: schedule.id,
        // The occurrence is a single dated job; the schedule keeps the
        // recurrence, so the task must not carry one of its own.
        recurrence: "none",
      });
    }
    if (due.nextDueOn !== schedule.next_due_on) {
      advances.set(schedule.id, due.nextDueOn);
    }
  }

  const pending = await withoutExistingTasks(supabase, rows);
  const { created, rejected } = await insertOnce(pending, (batch) =>
    supabase.from("tasks").insert(batch).select("id"),
  );

  const failed = new Set(rejected.map((row) => row.source_id));
  for (const [scheduleId, nextDueOn] of advances) {
    if (failed.has(scheduleId)) continue;
    await supabase
      .from("maintenance_schedules")
      .update({ next_due_on: nextDueOn })
      .eq("id", scheduleId);
  }

  return created;
}

/** Drop the occurrences a previous run already materialized. */
async function withoutExistingTasks(
  supabase: AdminClient,
  rows: TablesInsert<"tasks">[],
): Promise<TablesInsert<"tasks">[]> {
  if (rows.length === 0) return rows;

  const sourceIds = unique(
    rows
      .map((row) => row.source_id)
      .filter((value): value is string => typeof value === "string"),
  );
  const dueDates = rows
    .map((row) => row.due_on)
    .filter((value): value is string => typeof value === "string")
    .sort();
  if (sourceIds.length === 0 || dueDates.length === 0) return rows;

  // A date RANGE rather than a list of every date: a catch-up run can imply
  // hundreds of them, and the exact matching happens in the Set below anyway.
  const existing = new Set<string>();
  for (const batch of chunk(sourceIds)) {
    const { data, error } = await supabase
      .from("tasks")
      .select("source_id, due_on")
      .eq("source", "schedule")
      .in("source_id", batch)
      .gte("due_on", dueDates[0])
      .lte("due_on", dueDates[dueDates.length - 1]);
    // A failed pre-filter is not fatal: the unique index still refuses the
    // duplicates, insertOnce still replays around them.
    if (error || !data) return rows;
    for (const row of data) existing.add(`${row.source_id} ${row.due_on}`);
  }
  return rows.filter(
    (row) => !existing.has(`${row.source_id} ${row.due_on}`),
  );
}

/**
 * Recurring money becomes real transactions — the same pattern, over
 * `expenses.generated_from_id` instead of (source, source_id).
 *
 * The occurrence is deliberately a one-off (`recurrence: 'none'`,
 * `next_occurs_on: null`): if a generated row kept the recurrence it would
 * become a template itself, and next month's sweep would book the rent twice,
 * then four times.
 */
async function materializeExpenses(
  supabase: AdminClient,
  today: string,
): Promise<number> {
  const { data: templates, error } = await supabase
    .from("expenses")
    .select(
      "id, property_id, unit_id, kind, category, amount_cents, vendor, description, recurrence, next_occurs_on",
    )
    .neq("recurrence", "none")
    .not("next_occurs_on", "is", null)
    .lte("next_occurs_on", today)
    .order("next_occurs_on", { ascending: true })
    .limit(MATERIALIZE_BATCH);
  if (error || !templates || templates.length === 0) return 0;

  const rows: TablesInsert<"expenses">[] = [];
  const advances = new Map<string, string>();

  for (const template of templates) {
    if (!template.next_occurs_on) continue;

    let due;
    try {
      due = occurrencesDue(
        {
          nextDueOn: template.next_occurs_on,
          recurrence: template.recurrence,
        },
        today,
      );
    } catch {
      continue;
    }

    for (const incurredOn of due.occurrences) {
      rows.push({
        property_id: template.property_id,
        unit_id: template.unit_id,
        kind: template.kind,
        category: template.category,
        amount_cents: template.amount_cents,
        incurred_on: incurredOn,
        vendor: template.vendor,
        description: template.description,
        recurrence: "none",
        next_occurs_on: null,
        generated_from_id: template.id,
      });
    }
    if (due.nextDueOn !== template.next_occurs_on) {
      advances.set(template.id, due.nextDueOn);
    }
  }

  const pending = await withoutExistingExpenses(supabase, rows);
  const { created, rejected } = await insertOnce(pending, (batch) =>
    supabase.from("expenses").insert(batch).select("id"),
  );

  const failed = new Set(rejected.map((row) => row.generated_from_id));
  for (const [templateId, nextOccursOn] of advances) {
    if (failed.has(templateId)) continue;
    await supabase
      .from("expenses")
      .update({ next_occurs_on: nextOccursOn })
      .eq("id", templateId);
  }

  return created;
}

/** Drop the occurrences a previous run already booked. */
async function withoutExistingExpenses(
  supabase: AdminClient,
  rows: TablesInsert<"expenses">[],
): Promise<TablesInsert<"expenses">[]> {
  if (rows.length === 0) return rows;

  const templateIds = unique(
    rows
      .map((row) => row.generated_from_id)
      .filter((value): value is string => typeof value === "string"),
  );
  const dates = rows.map((row) => row.incurred_on).sort();
  if (templateIds.length === 0 || dates.length === 0) return rows;

  const existing = new Set<string>();
  for (const batch of chunk(templateIds)) {
    const { data, error } = await supabase
      .from("expenses")
      .select("generated_from_id, incurred_on")
      .in("generated_from_id", batch)
      .gte("incurred_on", dates[0])
      .lte("incurred_on", dates[dates.length - 1]);
    if (error || !data) return rows;
    for (const row of data) {
      existing.add(`${row.generated_from_id} ${row.incurred_on}`);
    }
  }
  return rows.filter(
    (row) => !existing.has(`${row.generated_from_id} ${row.incurred_on}`),
  );
}

// ---------------------------------------------------------------------------
// Duty 3 — reminders
//
// Every reminder names the FACT it announces in its dedupe key ("rent for
// lease X on 2026-09-01", "lease Y is 60 days out"), never the day the cron
// happened to run. That is what makes a second sweep — a retry, a manual
// invocation, a redeploy that fires the schedule again — write nothing, and it
// is also what stops the same rent being announced three mornings running as
// it walks through the notice window.
// ---------------------------------------------------------------------------

/**
 * A landlord follows the dashboard; a tenant lives in the portal. Sending
 * everyone the same URL would drop half the recipients on a page their role
 * has no business rendering.
 */
function leaseLink(
  role: Enums<"member_role">,
  propertyId: string,
  leaseId: string,
): string {
  return role === "tenant"
    ? `/portal/${propertyId}/lease`
    : `/properties/${propertyId}/leases/${leaseId}`;
}

async function leaseReminders(
  supabase: AdminClient,
  today: string,
): Promise<NotifyEntry[]> {
  const { data: leases, error } = await supabase
    .from("leases")
    .select("id, property_id, unit_id, start_date, end_date, rent_due_day")
    .eq("status", "active")
    .limit(REMINDER_BATCH);
  if (error || !leases || leases.length === 0) return [];

  const members = await loadActiveMembers(
    supabase,
    unique(leases.map((lease) => lease.property_id)),
  );
  const entries: NotifyEntry[] = [];

  for (const lease of leases) {
    const audience = [
      ...landlordsOf(members, lease.property_id),
      ...tenantsOfUnit(members, lease.property_id, lease.unit_id),
    ];
    if (audience.length === 0) continue;

    const term = {
      startDate: lease.start_date,
      endDate: lease.end_date,
      rentDueDay: lease.rent_due_day,
    };

    const rentDate = rentReminderDate(term, today);
    if (rentDate) {
      const ahead = daysBetween(today, rentDate);
      const title =
        ahead === 0
          ? "Rent is due today"
          : ahead === 1
            ? "Rent is due tomorrow"
            : `Rent is due in ${ahead} days`;
      for (const member of audience) {
        entries.push({
          userId: member.user_id,
          type: "rent_due",
          title,
          body: `Due ${rentDate}.`,
          propertyId: lease.property_id,
          linkPath: leaseLink(member.role, lease.property_id, lease.id),
          dedupeKey: `rent_due:${lease.id}:${rentDate}`,
        });
      }
    }

    const milestone = leaseRenewalMilestone(today, lease.end_date);
    if (milestone) {
      for (const member of audience) {
        entries.push({
          userId: member.user_id,
          type: "lease_ending",
          title: `Lease ends in ${milestone} days`,
          body: "Start the renewal conversation.",
          propertyId: lease.property_id,
          linkPath: leaseLink(member.role, lease.property_id, lease.id),
          dedupeKey: `lease_ending:${lease.id}:${milestone}`,
        });
      }
    }
  }

  return entries;
}

async function warrantyReminders(
  supabase: AdminClient,
  today: string,
): Promise<NotifyEntry[]> {
  const { data: warranties, error } = await supabase
    .from("warranties")
    .select("id, provider, expires_on, appliance_id")
    .gte("expires_on", today)
    .lte("expires_on", addDays(today, WARRANTY_LEAD_DAYS))
    .limit(REMINDER_BATCH);
  if (error || !warranties || warranties.length === 0) return [];

  // Warranties carry no property_id — the appliance owns that relationship
  // (0005), so it is a second read rather than an embed.
  const appliances: Array<{ id: string; name: string; property_id: string }> =
    [];
  for (const batch of chunk(
    unique(warranties.map((warranty) => warranty.appliance_id)),
  )) {
    const { data } = await supabase
      .from("appliances")
      .select("id, name, property_id")
      .in("id", batch);
    if (data) appliances.push(...data);
  }
  if (appliances.length === 0) return [];

  const applianceById = new Map(
    appliances.map((appliance) => [appliance.id, appliance]),
  );
  const members = await loadActiveMembers(
    supabase,
    unique(appliances.map((appliance) => appliance.property_id)),
  );

  const entries: NotifyEntry[] = [];
  for (const warranty of warranties) {
    const appliance = applianceById.get(warranty.appliance_id);
    if (!appliance || !warranty.expires_on) continue;

    for (const member of landlordsOf(members, appliance.property_id)) {
      entries.push({
        userId: member.user_id,
        type: "warranty_expiring",
        title: `${appliance.name}: warranty expires ${warranty.expires_on}`,
        body: `Cover from ${warranty.provider} ends in ${daysBetween(today, warranty.expires_on)} days.`,
        propertyId: appliance.property_id,
        linkPath: `/properties/${appliance.property_id}/appliances/${appliance.id}`,
        dedupeKey: `warranty_expiring:${warranty.id}:${warranty.expires_on}`,
      });
    }
  }
  return entries;
}

/**
 * "Water heater is past its expected lifespan" (spec.md §US5). Announced once
 * per appliance, ever: the dedupe key is the date it aged out, which does not
 * change, so nobody is told the same fridge is old every morning for a decade.
 *
 * The arithmetic is `purchase_date + expected_lifespan_years`, which cannot be
 * pushed into an index, so the query narrows to the rows that could possibly
 * qualify (appliances_lifespan_idx, 0008) and the filtering happens here.
 */
async function applianceAgeReminders(
  supabase: AdminClient,
  today: string,
): Promise<NotifyEntry[]> {
  const { data: appliances, error } = await supabase
    .from("appliances")
    .select("id, name, property_id, purchase_date, expected_lifespan_years")
    .not("purchase_date", "is", null)
    .not("expected_lifespan_years", "is", null)
    .limit(REMINDER_BATCH);
  if (error || !appliances || appliances.length === 0) return [];

  const aged = appliances
    .map((appliance) => ({
      appliance,
      endsOn: applianceLifespanEndsOn(
        appliance.purchase_date,
        appliance.expected_lifespan_years,
      ),
    }))
    .filter(
      (row): row is { appliance: (typeof appliances)[number]; endsOn: string } =>
        row.endsOn !== null && row.endsOn <= today,
    );
  if (aged.length === 0) return [];

  const members = await loadActiveMembers(
    supabase,
    unique(aged.map((row) => row.appliance.property_id)),
  );

  const entries: NotifyEntry[] = [];
  for (const { appliance, endsOn } of aged) {
    for (const member of landlordsOf(members, appliance.property_id)) {
      entries.push({
        userId: member.user_id,
        type: "appliance_aging",
        title: `${appliance.name} is past its expected lifespan`,
        body: `Expected to last until ${endsOn}. Worth budgeting for a replacement.`,
        propertyId: appliance.property_id,
        linkPath: `/properties/${appliance.property_id}/appliances/${appliance.id}`,
        dedupeKey: `appliance_aging:${appliance.id}:${endsOn}`,
      });
    }
  }
  return entries;
}

/**
 * Tasks due today go to whoever has to do them: the assignee if there is one,
 * otherwise the property's owners and managers — or, for a personal task with
 * no property at all, the person who wrote it.
 */
async function taskReminders(
  supabase: AdminClient,
  today: string,
): Promise<NotifyEntry[]> {
  const { data: tasks, error } = await supabase
    .from("tasks")
    .select("id, title, property_id, assigned_to, created_by")
    .eq("due_on", today)
    .is("completed_at", null)
    .limit(REMINDER_BATCH);
  if (error || !tasks || tasks.length === 0) return [];

  const members = await loadActiveMembers(
    supabase,
    unique(
      tasks
        .map((task) => task.property_id)
        .filter((value): value is string => value !== null),
    ),
  );

  const entries: NotifyEntry[] = [];
  for (const task of tasks) {
    const recipients = task.assigned_to
      ? [task.assigned_to]
      : task.property_id
        ? landlordsOf(members, task.property_id).map((member) => member.user_id)
        : [task.created_by];

    for (const userId of recipients) {
      entries.push({
        userId,
        type: "task_due",
        title: `Due today: ${task.title}`,
        propertyId: task.property_id,
        linkPath: "/tasks",
        dedupeKey: `task_due:${task.id}:${today}`,
      });
    }
  }
  return entries;
}

/**
 * Duty 3, assembled. Each family is gathered independently and a failure in
 * one produces no entries rather than an exception, so a warranty query that
 * falls over cannot cost anyone their rent reminder.
 */
async function generateReminders(
  supabase: AdminClient,
  today: string,
): Promise<number> {
  const families = await Promise.allSettled([
    leaseReminders(supabase, today),
    warrantyReminders(supabase, today),
    applianceAgeReminders(supabase, today),
    taskReminders(supabase, today),
  ]);

  const entries = families.flatMap((family) =>
    family.status === "fulfilled" ? family.value : [],
  );
  return await notifyMany(supabase, entries);
}

// ---------------------------------------------------------------------------
// Duty 4 — extraction-job sweep
// ---------------------------------------------------------------------------

interface SweepOutcome {
  /** Jobs re-invoked or given up on. */
  swept: number;
  /** True once a DB round-trip succeeded — this doubles as the keep-warm ping. */
  warmed: boolean;
}

/**
 * Runs on the service role because it repairs rows no end user owns: an
 * abandoned job belongs to the worker's half of the state machine, which RLS
 * deliberately closes to the app (0006_jobs.sql).
 *
 * `created_at` is the cutoff column rather than `started_at` because it is
 * never null and it is the leading edge of the (status, created_at) index —
 * and a job created more than ten minutes ago that is still unfinished is
 * stuck whichever of the two states it is sitting in.
 */
async function sweepExtractionJobs(
  supabase: AdminClient,
): Promise<SweepOutcome> {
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

// ---------------------------------------------------------------------------
// Duty 5 — the demo reset (M7)
// ---------------------------------------------------------------------------

interface DemoOutcome {
  /** True when the world was actually torn down and rebuilt tonight. */
  ran: boolean;
  /** Why it did not run, or how it failed — never a bare false. */
  note?: string;
  rows?: number;
  files?: number;
  durationMs?: number;
  warnings?: string[];
}

/**
 * "Demo data — resets nightly" is a promise the banner makes in both shells;
 * this is where it is kept (lib/db/demo-reset.ts does the work, and POST
 * /api/demo/reset calls exactly the same routine).
 *
 * It only maintains a world somebody chose to seed. Resetting an unseeded
 * database would *create* two demo properties and two accounts on a deployment
 * that never asked for them, which is not a thing a scheduled job should do
 * behind its owner's back — so a database with no `is_demo` rows is left alone
 * and says so.
 */
async function runDemoReset(supabase: AdminClient): Promise<DemoOutcome> {
  try {
    if (!(await hasDemoWorld(supabase))) {
      return {
        ran: false,
        note: "no demo world on this deployment — run `npm run seed:demo` to create one",
      };
    }

    const summary = await resetDemoWorld({ client: supabase });
    return {
      ran: true,
      rows: summary.seeded.totalRows,
      files: summary.seeded.files,
      durationMs: summary.durationMs,
      warnings: summary.warnings,
    };
  } catch (error) {
    // The reset names the step it died on; keep that in the summary rather
    // than reducing a rebuild failure to `false`.
    return {
      ran: false,
      note: error instanceof Error ? error.message : "demo reset failed",
    };
  }
}

/** Never let one duty's failure become the whole run's. */
async function attempt<T>(work: Promise<T>, fallback: T): Promise<T> {
  try {
    return await work;
  } catch {
    return fallback;
  }
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (
    !process.env.CRON_SECRET ||
    authHeader !== `Bearer ${process.env.CRON_SECRET}`
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json({
      warmed: false,
      materialized: 0,
      reminders: 0,
      sweptJobs: 0,
      demoReset: false,
      note: "Supabase service role is not configured — nothing ran.",
    });
  }

  const supabase = createAdminClient();
  const today = todayIso();

  const { swept, warmed } = await attempt(sweepExtractionJobs(supabase), {
    swept: 0,
    warmed: false,
  });
  const materializedTasks = await attempt(
    materializeSchedules(supabase, today),
    0,
  );
  const materializedExpenses = await attempt(
    materializeExpenses(supabase, today),
    0,
  );
  const reminders = await attempt(generateReminders(supabase, today), 0);

  // Last, deliberately: the reset deletes and rebuilds the demo world, and the
  // four duties above have just written reminders and materialized tasks into
  // it. Running it first would spend that work on rows about to be dropped.
  const demo = await attempt(runDemoReset(supabase), {
    ran: false,
    note: "demo reset threw before it could report",
  });

  return NextResponse.json({
    warmed,
    materialized: materializedTasks + materializedExpenses,
    materializedTasks,
    materializedExpenses,
    reminders,
    sweptJobs: swept,
    demoReset: demo.ran,
    demo,
  });
}
