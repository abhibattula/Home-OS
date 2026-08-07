/**
 * The demo reset (T075) — delete everything marked demo, then rebuild it.
 *
 * This is the idempotent entry point the whole milestone hangs off: it backs
 * `npm run seed:demo`, POST /api/demo/reset, and duty 5 of the nightly cron.
 * Running it twice in a row leaves exactly one demo world, because the first
 * thing it does is remove every trace of the last one.
 *
 * WHAT "EVERYTHING" MEANS, AND WHY IT IS ONLY THREE DELETES.
 *
 * The schema does the work. `properties.is_demo` and `profiles.is_demo` are the
 * only markers, and every other table reaches one of them by a cascading
 * foreign key: units, rooms, leases, documents, appliances, expenses, threads,
 * requests and invitations cascade from the property; contractors, personal
 * tasks, notifications, push subscriptions and assistant threads cascade from
 * the profile, which itself cascades from `auth.users`. So the routine is
 *
 *   1. read the ids (this is the only chance — after step 3 they are gone),
 *   2. purge the storage prefix for each demo property,
 *   3. delete the demo properties, then the demo auth users.
 *
 * Order matters in exactly one place: storage first. Deleting the properties
 * first would leave the bucket holding objects under an id nothing remembers.
 *
 * WHAT FAILS LOUDLY AND WHAT ONLY WARNS. A database error aborts the reset —
 * a half-purged world is worse than a stale one. A Storage error is collected
 * as a warning instead: orphaned objects are untidiness, and refusing to
 * rebuild the demo because one file would not delete would trade a real
 * problem for a much worse one. Both end up in the response either way.
 *
 * Service role throughout — the seeder/reset is one of the four callers
 * data-model.md §RLS #5 permits, and it acts for nobody, so there is no
 * `auth.uid()` for RLS to scope it by.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";
import { DEMO_EMAILS } from "@/lib/demo/accounts";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEMO_BUCKET,
  seedDemoWorld,
  type DemoSeedSummary,
} from "@/supabase/seed/seed-demo";

type AdminClient = SupabaseClient<Database>;

/** Storage lists a page at a time; deletes take a batch. */
const LIST_PAGE = 100;
const REMOVE_BATCH = 100;

/** Enough pages of auth users to find two known emails on any sane project. */
const AUTH_PAGES = 10;

export interface DemoPurgeSummary {
  properties: number;
  users: number;
  objects: number;
  warnings: string[];
}

export interface DemoResetSummary extends DemoPurgeSummary {
  seeded: DemoSeedSummary;
  durationMs: number;
}

function describe(error: { message: string; code?: string }): string {
  return error.code ? `${error.message} (${error.code})` : error.message;
}

function fail(step: string, detail: unknown): never {
  const message =
    detail instanceof Error
      ? detail.message
      : typeof detail === "string"
        ? detail
        : JSON.stringify(detail);
  throw new Error(`demo reset: ${step} — ${message}`);
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

/**
 * Every object under a prefix, walked depth-first.
 *
 * Supabase Storage has no recursive list: `list()` returns one directory level,
 * with folders distinguishable only by a null `id`. Demo paths are two levels
 * (`{propertyId}/documents/...`, `{propertyId}/maintenance/...`), but the walk
 * is written generally so a future folder does not quietly survive the purge.
 */
async function listObjectsUnder(
  supabase: AdminClient,
  prefix: string,
  warnings: string[],
): Promise<string[]> {
  const found: string[] = [];
  const pending = [prefix];

  while (pending.length > 0) {
    const directory = pending.pop() as string;
    let offset = 0;

    for (;;) {
      const { data, error } = await supabase.storage
        .from(DEMO_BUCKET)
        .list(directory, { limit: LIST_PAGE, offset });
      if (error) {
        warnings.push(`could not list ${DEMO_BUCKET}/${directory}: ${error.message}`);
        break;
      }
      if (!data || data.length === 0) break;

      for (const entry of data) {
        const path = `${directory}/${entry.name}`;
        // A folder has no id of its own; a file does.
        if (entry.id === null) pending.push(path);
        else found.push(path);
      }

      if (data.length < LIST_PAGE) break;
      offset += data.length;
    }
  }

  return found;
}

async function purgeStoragePrefix(
  supabase: AdminClient,
  prefix: string,
  warnings: string[],
): Promise<number> {
  const paths = await listObjectsUnder(supabase, prefix, warnings);
  if (paths.length === 0) return 0;

  let removed = 0;
  for (let start = 0; start < paths.length; start += REMOVE_BATCH) {
    const batch = paths.slice(start, start + REMOVE_BATCH);
    const { error } = await supabase.storage.from(DEMO_BUCKET).remove(batch);
    if (error) {
      warnings.push(
        `could not remove ${batch.length} object(s) under ${prefix}: ${error.message}`,
      );
      continue;
    }
    removed += batch.length;
  }
  return removed;
}

// ---------------------------------------------------------------------------
// Auth users
// ---------------------------------------------------------------------------

/**
 * The demo auth users, found two ways on purpose.
 *
 * `profiles.is_demo` is the authoritative marker, but a profile row can be gone
 * while its auth user is not (a previous purge that died between the two
 * deletes). Scanning for the two known emails as well means the next run still
 * cleans up, rather than failing at `createUser` with "already registered"
 * forever.
 */
async function findDemoUserIds(supabase: AdminClient): Promise<string[]> {
  const ids = new Set<string>();

  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id")
    .eq("is_demo", true);
  if (error) fail("reading demo profiles", describe(error));
  for (const profile of profiles ?? []) ids.add(profile.id);

  const emails = new Set(
    Object.values(DEMO_EMAILS).map((email) => email.toLowerCase()),
  );
  for (let page = 1; page <= AUTH_PAGES; page += 1) {
    const { data, error: listError } = await supabase.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (listError) fail("listing auth users", listError);
    const users = data?.users ?? [];
    for (const user of users) {
      const isDemoEmail = emails.has((user.email ?? "").toLowerCase());
      const flagged = (user.app_metadata as { is_demo?: unknown } | null)
        ?.is_demo;
      if (isDemoEmail || flagged === true) ids.add(user.id);
    }
    if (users.length < 200) break;
  }

  return [...ids];
}

// ---------------------------------------------------------------------------
// Purge
// ---------------------------------------------------------------------------

/**
 * Remove every demo row and every demo object. Safe to run against a database
 * that has never been seeded — it simply finds nothing.
 */
export async function purgeDemoData(
  supabase: AdminClient,
): Promise<DemoPurgeSummary> {
  const warnings: string[] = [];

  const { data: properties, error: propertyError } = await supabase
    .from("properties")
    .select("id")
    .eq("is_demo", true);
  if (propertyError) fail("reading demo properties", describe(propertyError));
  const propertyIds = (properties ?? []).map((property) => property.id);

  const userIds = await findDemoUserIds(supabase);

  // Storage first: after the property rows go, nothing remembers these ids.
  let objects = 0;
  for (const propertyId of propertyIds) {
    objects += await purgeStoragePrefix(supabase, propertyId, warnings);
  }

  if (propertyIds.length > 0) {
    const { error } = await supabase
      .from("properties")
      .delete()
      .in("id", propertyIds);
    if (error) fail("deleting demo properties", describe(error));
  }

  for (const userId of userIds) {
    const { error } = await supabase.auth.admin.deleteUser(userId);
    // A user that is already gone is the desired end state, not a failure.
    if (error && !/not found/i.test(error.message)) {
      fail(`deleting demo auth user ${userId}`, error);
    }
  }

  return {
    properties: propertyIds.length,
    users: userIds.length,
    objects,
    warnings,
  };
}

/**
 * Is there a demo world here at all?
 *
 * The nightly cron asks before it resets. A reset on an unseeded database would
 * *create* a demo world out of nowhere, which is a surprising thing for a
 * scheduled job to do to somebody's real deployment — so the cron maintains a
 * world a human chose to seed, and never conjures one.
 */
export async function hasDemoWorld(supabase: AdminClient): Promise<boolean> {
  const { count: properties, error: propertyError } = await supabase
    .from("properties")
    .select("id", { count: "exact", head: true })
    .eq("is_demo", true);
  if (propertyError) fail("counting demo properties", describe(propertyError));
  if ((properties ?? 0) > 0) return true;

  const { count: profiles, error: profileError } = await supabase
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("is_demo", true);
  if (profileError) fail("counting demo profiles", describe(profileError));
  return (profiles ?? 0) > 0;
}

// ---------------------------------------------------------------------------
// Reset
// ---------------------------------------------------------------------------

export interface DemoResetOptions {
  /** Reuse a client instead of building one (the cron already has one). */
  client?: AdminClient;
  /** Injectable clock, so a reset can be anchored to a known instant. */
  now?: Date;
}

/**
 * Purge, then seed. The one function `npm run seed:demo`, the guarded endpoint
 * and the nightly cron all call, so there is exactly one definition of what the
 * demo world is and exactly one way to rebuild it.
 */
export async function resetDemoWorld(
  options: DemoResetOptions = {},
): Promise<DemoResetSummary> {
  // Exactly what createAdminClient() reads, and no more. `isSupabaseAdminConfigured()`
  // additionally wants the anon key, which every Next deployment has and the
  // seeding CLI has no use for — checking it here would refuse a perfectly
  // valid `npm run seed:demo`.
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
  if (!options.client && !configured) {
    throw new Error(
      "demo reset: the Supabase service role is not configured — set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  const started = Date.now();
  const supabase = options.client ?? createAdminClient();

  const purged = await purgeDemoData(supabase);
  const seeded = await seedDemoWorld(supabase, { now: options.now });

  return { ...purged, seeded, durationMs: Date.now() - started };
}
