/**
 * The demo seeder (T074) — one of the four places the service role is allowed
 * (Constitution P1, data-model.md §RLS #5).
 *
 * It writes the world supabase/seed/demo-world.ts describes: two demo auth
 * users, two properties, and everything that hangs off them, in foreign-key
 * order, with the fixture PDFs and generated placeholders uploaded into the
 * private `property-files` bucket first so no document row ever points at a
 * missing object.
 *
 * IT IS NOT IDEMPOTENT ON ITS OWN, AND THAT IS DELIBERATE. Running it twice
 * would produce two of everything. The idempotent entry point is
 * `resetDemoWorld()` in lib/db/demo-reset.ts — delete-everything-marked-demo,
 * then seed — and it is what `npm run seed:demo`, POST /api/demo/reset and the
 * nightly cron all call. Splitting the two keeps "what the world is" separate
 * from "how the old one is torn down", which is the only way either half stays
 * readable.
 *
 * EVERY FAILURE NAMES ITS STEP. A seeder that reports `null value in column
 * "x"` and nothing else is a seeder nobody can fix at 2am, so each phase is
 * wrapped and rethrown as `demo seed: <step> — <postgres said this>`.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/database.types";
import {
  DEMO_EMAILS,
  DEMO_NAMES,
  DEMO_PERSONAS,
  demoPassword,
  type DemoPersona,
} from "@/lib/demo/accounts";

import { demoClock } from "./demo-dates";
import {
  buildDemoWorld,
  type DemoFixtureName,
  type DemoUserIds,
  type DemoWorld,
} from "./demo-world";

/** The private bucket every demo file lands in (0003_claims_storage.sql). */
export const DEMO_BUCKET = "property-files";

/** PostgREST is happier with a few hundred rows than with a thousand. */
const INSERT_CHUNK = 200;

type AdminClient = SupabaseClient<Database>;
type TableName = keyof Database["public"]["Tables"];

export interface DemoSeedSummary {
  /** The auth user ids behind the two personas. */
  users: DemoUserIds;
  /** Objects uploaded to `property-files`. */
  files: number;
  /** Rows written, per table — what a first real run should be read against. */
  rows: Partial<Record<TableName, number>>;
  /** Total rows, so a caller can say "1,043 rows" without summing. */
  totalRows: number;
  /** The instant the world is anchored to (every date is relative to it). */
  seededAt: string;
}

export interface SeedDemoOptions {
  /** Injectable clock — the tests and a reproducible run both want one. */
  now?: Date;
}

// ---------------------------------------------------------------------------
// Failure reporting
// ---------------------------------------------------------------------------

function fail(step: string, detail: unknown): never {
  const message =
    detail instanceof Error
      ? detail.message
      : typeof detail === "string"
        ? detail
        : JSON.stringify(detail);
  throw new Error(`demo seed: ${step} — ${message}`);
}

interface PostgrestFailure {
  message: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

function describe(error: PostgrestFailure): string {
  const parts = [error.message];
  if (error.code) parts.push(`(${error.code})`);
  if (error.details) parts.push(`details: ${error.details}`);
  if (error.hint) parts.push(`hint: ${error.hint}`);
  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// The two demo auth users
// ---------------------------------------------------------------------------

/**
 * `is_demo` travels in `app_metadata`, which the user cannot edit, and the
 * `handle_new_user()` trigger (0001_core.sql) copies it onto `profiles.is_demo`
 * — the column the reset routine later hunts by. Putting it in `user_metadata`
 * instead would let a signed-in demo visitor un-mark themselves and survive the
 * nightly purge.
 */
async function findUserByEmail(
  supabase: AdminClient,
  email: string,
): Promise<string | null> {
  const target = email.toLowerCase();
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) fail("listing auth users", error);
    const users = data?.users ?? [];
    const match = users.find(
      (user) => (user.email ?? "").toLowerCase() === target,
    );
    if (match) return match.id;
    if (users.length < 200) return null;
  }
  return null;
}

async function ensureDemoUser(
  supabase: AdminClient,
  persona: DemoPersona,
): Promise<string> {
  const email = DEMO_EMAILS[persona];
  const password = demoPassword(persona);
  const metadata = {
    email_confirm: true,
    app_metadata: { is_demo: true },
    user_metadata: { full_name: DEMO_NAMES[persona] },
  };

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    ...metadata,
  });
  if (!error && data?.user) return data.user.id;

  // Already there — a purge that half-finished, or someone seeding twice
  // without a reset. Re-stamp it rather than leaving a stale password behind.
  const existing = await findUserByEmail(supabase, email);
  if (!existing) {
    fail(`creating the demo ${persona} (${email})`, error ?? "no user returned");
  }

  const { error: updateError } = await supabase.auth.admin.updateUserById(
    existing,
    { password, ...metadata },
  );
  if (updateError) {
    fail(`updating the existing demo ${persona} (${email})`, updateError);
  }
  return existing;
}

/**
 * Create both personas and make sure their profile rows say what they should.
 * The profile is written by a trigger, so this is a correction pass rather than
 * an insert: a user that already existed keeps whatever name it had otherwise.
 */
export async function ensureDemoUsers(
  supabase: AdminClient,
): Promise<DemoUserIds> {
  const ids = {} as Record<DemoPersona, string>;
  for (const persona of DEMO_PERSONAS) {
    ids[persona] = await ensureDemoUser(supabase, persona);
  }

  for (const persona of DEMO_PERSONAS) {
    const { error } = await supabase
      .from("profiles")
      .update({
        full_name: DEMO_NAMES[persona],
        email: DEMO_EMAILS[persona],
        is_demo: true,
      })
      .eq("id", ids[persona]);
    if (error) fail(`stamping the demo ${persona} profile`, describe(error));
  }

  return { owner: ids.owner, tenant: ids.tenant };
}

// ---------------------------------------------------------------------------
// Fixtures on disk
// ---------------------------------------------------------------------------

/**
 * Where sample-lease.pdf might be, depending on who is running this.
 *
 * `process.cwd()` covers `npm run seed:demo` and `next dev`/`next start` from
 * the repo root. The `import.meta.url` candidate covers a bundled server build,
 * where the module has been moved but the traced fixture sits beside it
 * (next.config.ts includes them via outputFileTracingIncludes). If neither
 * works the error lists everything it tried, because "ENOENT" on its own tells
 * the next person nothing.
 *
 * The cost, accepted knowingly: reading a computed path makes Turbopack trace
 * the whole project into /api/demo/reset's bundle ("Dynamic filesystem access
 * causes tracing of the whole project"). That is a fatter cold start on one
 * cron-only route, in exchange for a reset that cannot fail with ENOENT on a
 * deployment whose layout differs from the developer's. The alternative —
 * base64-embedding two 4 KB PDFs into a generated module — would put a second
 * copy of the fixtures in the repo, free to drift from the ones
 * `npm run fixtures` writes and lib/ai/mock.ts quotes.
 */
function fixtureCandidates(name: DemoFixtureName): string[] {
  const candidates = [
    join(process.cwd(), "supabase", "seed", "fixtures", name),
    join(process.cwd(), "..", "supabase", "seed", "fixtures", name),
  ];
  try {
    candidates.push(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));
  } catch {
    // A bundler rewrote import.meta.url out of existence; the cwd paths stand.
  }
  return candidates;
}

export async function readFixture(name: DemoFixtureName): Promise<Uint8Array> {
  const tried = fixtureCandidates(name);
  for (const candidate of tried) {
    try {
      return await readFile(candidate);
    } catch {
      // Try the next one; the throw below reports all of them at once.
    }
  }
  fail(
    `reading the fixture ${name}`,
    `not found. Tried:\n  ${tried.join("\n  ")}\nRun \`npm run fixtures\` to regenerate them.`,
  );
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

async function insertChunked<T extends TableName>(
  supabase: AdminClient,
  table: T,
  rows: Array<Database["public"]["Tables"][T]["Insert"]>,
): Promise<number> {
  if (rows.length === 0) return 0;

  for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
    const batch = rows.slice(start, start + INSERT_CHUNK);
    // `table` is a type parameter, so PostgREST's per-table row union cannot be
    // narrowed here. The rows were built as TablesInsert<...> in demo-world.ts,
    // which is where the type checking that matters happens.
    const { error } = await supabase.from(table).insert(batch as never);
    if (error) {
      fail(
        `inserting ${rows.length} row(s) into ${table} (batch at index ${start})`,
        describe(error),
      );
    }
  }
  return rows.length;
}

async function uploadFiles(
  supabase: AdminClient,
  world: DemoWorld,
): Promise<number> {
  const fixtures = new Map<DemoFixtureName, Uint8Array>();

  for (const file of world.files) {
    let body: Uint8Array;
    if (file.body.kind === "bytes") {
      body = file.body.bytes;
    } else {
      const cached = fixtures.get(file.body.fixture);
      body = cached ?? (await readFixture(file.body.fixture));
      fixtures.set(file.body.fixture, body);
      // The document row could not know a fixture's size until now.
      for (const document of world.documents) {
        if (document.storage_path === file.path) {
          document.size_bytes = body.length;
        }
      }
    }

    const { error } = await supabase.storage
      .from(DEMO_BUCKET)
      .upload(file.path, body, {
        contentType: file.contentType,
        // A reseed re-uses the bucket even if the purge could not reach it.
        upsert: true,
      });
    if (error) {
      fail(`uploading ${file.path} to the ${DEMO_BUCKET} bucket`, error);
    }
  }

  return world.files.length;
}

/**
 * Write a built world. Insert order below IS the foreign-key order — threads
 * before the requests that point at them, requests before the participants and
 * messages that hang off those threads.
 */
export async function writeDemoWorld(
  supabase: AdminClient,
  world: DemoWorld,
  seededAt: string,
  users: DemoUserIds,
): Promise<DemoSeedSummary> {
  const rows: Partial<Record<TableName, number>> = {};

  const write = async <T extends TableName>(
    table: T,
    values: Array<Database["public"]["Tables"][T]["Insert"]>,
  ): Promise<void> => {
    rows[table] = await insertChunked(supabase, table, values);
  };

  // The property rows come first, before a single byte is uploaded. Storage
  // paths are `{propertyId}/...` and the purge enumerates prefixes from
  // `properties where is_demo` — so files written under a property id that
  // never reached the table would be invisible to every future reset and would
  // sit in the bucket forever. Landing the rows first means a half-finished
  // seed is still fully cleanable.
  await write("properties", world.properties);
  const files = await uploadFiles(supabase, world);

  await write("units", world.units);
  await write("rooms", world.rooms);

  // Upsert, not insert: `handle_new_property()` (0002_authz.sql) fires on every
  // property insert — with no `auth.uid()` guard, so it fires for the service
  // role too — and has already created an active owner membership for
  // `created_by` on each property above. A plain insert would collide with it
  // on `unique (property_id, user_id)` and take the whole batch down. The
  // upsert also restores the back-dated `created_at` the trigger stamped as
  // `now()`, which is what `custom_access_token_hook` orders by when it picks
  // the demo owner's default property.
  if (world.members.length > 0) {
    const { error } = await supabase
      .from("property_members")
      .upsert(world.members, { onConflict: "property_id,user_id" });
    if (error) fail("seating property members", describe(error));
  }
  rows.property_members = world.members.length;

  await write("invitations", world.invitations);
  await write("documents", world.documents);
  await write("extraction_jobs", world.extractionJobs);
  await write("appliances", world.appliances);
  await write("warranties", world.warranties);
  await write("maintenance_schedules", world.schedules);
  await write("leases", world.leases);
  await write("lease_tenants", world.leaseTenants);
  await write("contractors", world.contractors);
  await write("expenses", world.expenses);
  await write("tasks", world.tasks);
  await write("threads", world.threads);
  await write("maintenance_requests", world.requests);

  // Upsert, not insert: 0007_maintenance_chat.sql seats the reporter and every
  // owner|manager the moment a request lands, so a plain insert would collide
  // with rows the database wrote a millisecond ago. The upsert is also what
  // stamps `last_read_at`, which is the only reason an unread badge appears.
  if (world.threadParticipants.length > 0) {
    const { error } = await supabase
      .from("thread_participants")
      .upsert(world.threadParticipants, { onConflict: "thread_id,user_id" });
    if (error) fail("seating thread participants", describe(error));
  }
  rows.thread_participants = world.threadParticipants.length;

  await write("messages", world.messages);
  await write("notifications", world.notifications);
  await write("assistant_threads", world.assistantThreads);
  await write("assistant_messages", world.assistantMessages);

  const totalRows = Object.values(rows).reduce(
    (total, count) => total + (count ?? 0),
    0,
  );

  return { users, files, rows, totalRows, seededAt };
}

/**
 * Build the world for `now` and write it.
 *
 * Assumes nothing demo-marked is already in the database — call
 * `resetDemoWorld()` (lib/db/demo-reset.ts) unless you know that for a fact.
 */
export async function seedDemoWorld(
  supabase: AdminClient,
  options: SeedDemoOptions = {},
): Promise<DemoSeedSummary> {
  const clock = demoClock(options.now ?? new Date());
  const users = await ensureDemoUsers(supabase);
  const world = buildDemoWorld(clock, users);
  return await writeDemoWorld(supabase, world, clock.now, users);
}
