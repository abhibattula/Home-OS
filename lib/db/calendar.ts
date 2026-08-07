/**
 * Calendar reads (T060, FR-023) — one query over `public.calendar_events`.
 *
 * The view is the whole security model here: it is declared
 * `security_invoker = true` (0008), so each of its five branches is filtered by
 * the caller's own RLS exactly as a direct SELECT would be. This module
 * therefore asks for a date window and nothing else — there is no "which
 * properties am I allowed to see" clause below, because writing one would be
 * re-implementing the policies in TypeScript (Constitution P1).
 *
 * Two follow-up reads exist for one reason: a warranty event and a schedule
 * event both live on an *appliance's* page, and the view carries their own ids,
 * not the appliance's. Resolving that once per render (batched) is what lets a
 * click land on the record itself rather than on a list.
 */
import type { Views } from "@/lib/db";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { chunk, unique } from "@/lib/utils/collections";
import {
  calendarEventHref,
  isCalendarKind,
  sourceKey,
  type CalendarKind,
} from "@/lib/utils/calendar";

/** A calendar row with its kind narrowed and its destination resolved. */
export interface CalendarEvent {
  /** `lease` | `warranty` | `schedule` | `task` — the relation it came from. */
  source: string;
  sourceId: string | null;
  propertyId: string | null;
  propertyName: string | null;
  title: string;
  /** `YYYY-MM-DD`. */
  date: string;
  kind: CalendarKind;
  /** Where clicking it goes — the source record, never a calendar page. */
  href: string;
}

export interface CalendarProperty {
  id: string;
  name: string;
}

/**
 * A month grid is at most six weeks and the agenda shares its window, so this
 * ceiling is only ever reached by a portfolio with dozens of leases. Passing it
 * would drop the tail of a month rather than time the page out.
 */
const EVENT_LIMIT = 1000;

/**
 * Everything dated inside `[from, to]` that the caller may see, oldest first.
 *
 * Rows whose `kind` is not one this build knows how to render are dropped: the
 * view's `kind` is free text (like `notifications.type`), and a colourless,
 * label-less event is worse than an absent one. Adding a kind is one entry in
 * CALENDAR_KIND_LABELS, not a migration.
 */
export async function listCalendarEvents(
  from: string,
  to: string,
  options: { propertyId?: string | null } = {},
): Promise<CalendarEvent[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();

  let query = supabase
    .from("calendar_events")
    .select("source, source_id, property_id, title, date, kind")
    .gte("date", from)
    .lte("date", to);
  if (options.propertyId) query = query.eq("property_id", options.propertyId);

  const { data, error } = await query
    .order("date", { ascending: true })
    .limit(EVENT_LIMIT);
  if (error || !data) return [];

  // Every column of a view is nullable to the type generator (Postgres does not
  // carry NOT NULL through a UNION), so the shape is checked rather than
  // assumed — see the note on Views<"calendar_events"> in database.types.ts.
  const rows = (data as Views<"calendar_events">[]).filter(
    (row): row is Views<"calendar_events"> & {
      title: string;
      date: string;
      kind: CalendarKind;
      source: string;
    } =>
      typeof row.title === "string" &&
      typeof row.date === "string" &&
      typeof row.source === "string" &&
      isCalendarKind(row.kind),
  );
  if (rows.length === 0) return [];

  const [propertyNames, applianceBySource] = await Promise.all([
    propertyNameMap(supabase, rows.map((row) => row.property_id)),
    applianceLinks(supabase, rows),
  ]);

  return rows.map((row) => {
    const event = {
      source: row.source,
      sourceId: row.source_id,
      propertyId: row.property_id,
      kind: row.kind,
    };
    return {
      ...event,
      propertyName: row.property_id
        ? (propertyNames[row.property_id] ?? null)
        : null,
      title: row.title,
      date: row.date,
      href: calendarEventHref(event, applianceBySource),
    } satisfies CalendarEvent;
  });
}

/** The properties the caller manages — the calendar's property filter. */
export async function listCalendarProperties(): Promise<CalendarProperty[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("properties")
    .select("id, name")
    .order("name", { ascending: true });
  if (error || !data) return [];
  return data;
}

type Client = Awaited<ReturnType<typeof createClient>>;

async function propertyNameMap(
  supabase: Client,
  propertyIds: Array<string | null>,
): Promise<Record<string, string>> {
  const ids = unique(
    propertyIds.filter((id): id is string => typeof id === "string"),
  );
  if (ids.length === 0) return {};

  const names: Record<string, string> = {};
  for (const batch of chunk(ids)) {
    const { data } = await supabase
      .from("properties")
      .select("id, name")
      .in("id", batch);
    for (const row of data ?? []) names[row.id] = row.name;
  }
  return names;
}

/**
 * `source:source_id` → appliance id, for the two kinds of event that are shown
 * on an appliance's page. Both lookups are best effort: a missing answer costs
 * a link to the appliance list, never the event.
 */
async function applianceLinks(
  supabase: Client,
  rows: Array<{ source: string; source_id: string | null }>,
): Promise<Record<string, string | null>> {
  const warrantyIds = unique(
    rows
      .filter((row) => row.source === "warranty")
      .map((row) => row.source_id)
      .filter((id): id is string => typeof id === "string"),
  );
  const scheduleIds = unique(
    rows
      .filter((row) => row.source === "schedule")
      .map((row) => row.source_id)
      .filter((id): id is string => typeof id === "string"),
  );

  const links: Record<string, string | null> = {};

  for (const batch of chunk(warrantyIds)) {
    const { data } = await supabase
      .from("warranties")
      .select("id, appliance_id")
      .in("id", batch);
    for (const row of data ?? []) {
      links[sourceKey("warranty", row.id)] = row.appliance_id;
    }
  }

  for (const batch of chunk(scheduleIds)) {
    const { data } = await supabase
      .from("maintenance_schedules")
      .select("id, appliance_id")
      .in("id", batch);
    for (const row of data ?? []) {
      links[sourceKey("schedule", row.id)] = row.appliance_id;
    }
  }

  return links;
}
