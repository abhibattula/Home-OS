/**
 * Run the real RLS policies against a real PostgreSQL engine, with no Docker.
 *
 * PGlite is PostgreSQL compiled to WebAssembly, running in this process. We
 * stand up a shim for the pieces Supabase supplies (the `auth` and `storage`
 * schemas, the anon/authenticated/service_role roles, `auth.uid()`), apply
 * every migration in order, and then query as a given persona by setting the
 * same JWT GUC that PostgREST sets per request and switching to the
 * `authenticated` role. RLS applies because `authenticated` does not own the
 * tables.
 *
 * WHAT THIS PROVES: the policies as written allow and deny what data-model.md
 * says they should, and the migrations apply cleanly in order.
 *
 * WHAT IT DOES NOT PROVE: PostgREST's own request handling, GoTrue token
 * issuance, storage-object policies (there is no storage engine here), or
 * Realtime authorization. Those still need the full stack — which is what
 * `tests/rls/*.matrix.test.ts` covers when `supabase start` is available.
 * This harness is a floor, not a ceiling: it means the security model is never
 * completely unverified, even on a machine that cannot run Docker.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");

export type Persona =
  | "owner"
  | "manager"
  | "tenant"
  | "family"
  | "contractor"
  | "stranger";

export type QueryResult<T = Record<string, unknown>> =
  | { ok: true; rows: T[] }
  | { ok: false; error: string };

export type Harness = {
  db: PGlite;
  ids: Record<string, string>;
  /** Run SQL as a persona, through RLS, the way PostgREST would. */
  as<T = Record<string, unknown>>(
    persona: Persona,
    sql: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
  close(): Promise<void>;
};

/**
 * Boot Postgres, apply the shim and every migration, and seed one rental
 * property with a member in each role. Slow enough (a few seconds) that
 * callers should do this once in `beforeAll`.
 */
export async function createHarness(): Promise<Harness> {
  const db = await PGlite.create({ extensions: { btree_gist } });

  await db.exec(readFileSync(join(here, "supabase-shim.sql"), "utf8"));

  const migrations = join(repoRoot, "supabase", "migrations");
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    await db.exec(readFileSync(join(migrations, file), "utf8"));
  }

  const ids: Record<string, string> = {};
  const newId = async () =>
    (await db.query<{ id: string }>("select gen_random_uuid() as id")).rows[0].id;

  const personas: Persona[] = [
    "owner",
    "manager",
    "tenant",
    "family",
    "contractor",
    "stranger",
  ];
  for (const persona of personas) {
    ids[persona] = await newId();
    await db.query("insert into auth.users (id, email) values ($1, $2)", [
      ids[persona],
      `${persona}@test.local`,
    ]);
  }

  ids.property = await newId();
  await db.query(
    `insert into public.properties (id, created_by, name, mode, address_line1, city, state, postal_code)
     values ($1, $2, 'Birchwood Duplex', 'rental', '41 Maple Street', 'Ashfield', 'OR', '97301')`,
    [ids.property, ids.owner],
  );

  ids.unitA = await newId();
  ids.unitB = await newId();
  await db.query(
    "insert into public.units (id, property_id, name) values ($1, $2, 'Unit A')",
    [ids.unitA, ids.property],
  );
  await db.query(
    "insert into public.units (id, property_id, name) values ($1, $2, 'Unit B')",
    [ids.unitB, ids.property],
  );

  // The owner's membership is created by a trigger on property insert.
  const others: [Persona, string, string | null][] = [
    ["manager", "manager", null],
    ["tenant", "tenant", ids.unitA],
    ["family", "family", null],
    ["contractor", "contractor", null],
  ];
  for (const [persona, role, unit] of others) {
    await db.query(
      `insert into public.property_members (property_id, user_id, role, unit_id, status)
       values ($1, $2, $3::member_role, $4, 'active')`,
      [ids.property, ids[persona], role, unit],
    );
  }

  ids.leaseA = await newId();
  ids.leaseB = await newId();
  for (const [id, unit] of [
    [ids.leaseA, ids.unitA],
    [ids.leaseB, ids.unitB],
  ] as const) {
    await db.query(
      `insert into public.leases (id, property_id, unit_id, status, start_date, end_date,
         rent_amount_cents, rent_due_day, deposit_cents)
       values ($1, $2, $3, 'active', current_date - 30, current_date + 300, 185000, 1, 185000)`,
      [id, ids.property, unit],
    );
  }

  await db.query(
    `insert into public.expenses (property_id, kind, category, amount_cents, incurred_on)
     values ($1, 'expense', 'plumbing', 24500, current_date)`,
    [ids.property],
  );

  ids.request = await newId();
  await db.query(
    `insert into public.maintenance_requests
       (id, property_id, unit_id, created_by, title, description, status, priority, category)
     values ($1, $2, $3, $4, 'Leaking pipe', 'Under the sink', 'open', 'high', 'plumbing')`,
    [ids.request, ids.property, ids.unitA, ids.tenant],
  );

  async function as<T = Record<string, unknown>>(
    persona: Persona,
    sql: string,
    params: unknown[] = [],
  ): Promise<QueryResult<T>> {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
      ids[persona],
    ]);
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: ids[persona], role: "authenticated" }),
    ]);
    await db.exec("set role authenticated");
    try {
      const result = await db.query<T>(sql, params);
      return { ok: true, rows: result.rows };
    } catch (error) {
      return { ok: false, error: String((error as Error).message).split("\n")[0] };
    } finally {
      await db.exec("reset role");
    }
  }

  return { db, ids, as, close: () => db.close() };
}
