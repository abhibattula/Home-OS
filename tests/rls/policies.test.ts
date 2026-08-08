/**
 * The authorization model, verified against a real PostgreSQL engine.
 *
 * Constitution P5 makes the RLS matrix the one must-not-skip suite. The
 * `*.matrix.test.ts` files in this directory drive supabase-js over HTTP and
 * therefore skip when `supabase start` has not been run — which, on a machine
 * without Docker, means the security model goes completely unverified.
 *
 * This file closes that hole. It applies the real migrations to PGlite
 * (PostgreSQL compiled to WASM) and queries as each persona the way PostgREST
 * does: `set role authenticated`, with the JWT claim GUC that `auth.uid()`
 * reads. No Docker, no network, runs in `npm test`.
 *
 * See pglite-harness.ts for exactly what this does and does not prove.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createHarness, type Harness } from "./pglite-harness";

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
}, 120_000);

afterAll(async () => {
  await h?.close();
});

describe("profiles", () => {
  it("creates one profile per auth user, by trigger", async () => {
    const result = await h.db.query<{ n: number }>(
      "select count(*)::int as n from public.profiles",
    );
    expect(result.rows[0].n).toBe(6);
  });
});

describe("properties — membership decides visibility", () => {
  it.each(["owner", "manager", "tenant", "family", "contractor"] as const)(
    "%s sees the property",
    async (persona) => {
      const result = await h.as(persona, "select id from public.properties");
      expect(result.ok && result.rows.length).toBe(1);
    },
  );

  it("a stranger sees nothing", async () => {
    const result = await h.as("stranger", "select id from public.properties");
    expect(result.ok && result.rows.length).toBe(0);
  });
});

describe("expenses — money is owner and manager only", () => {
  it.each(["owner", "manager"] as const)("%s sees expenses", async (persona) => {
    const result = await h.as(persona, "select id from public.expenses");
    expect(result.ok && result.rows.length).toBe(1);
  });

  it.each(["tenant", "family", "contractor", "stranger"] as const)(
    "%s sees no expenses",
    async (persona) => {
      const result = await h.as(persona, "select id from public.expenses");
      expect(result.ok && result.rows.length).toBe(0);
    },
  );
});

describe("leases — a tenant is scoped to their own unit", () => {
  it("the owner sees both units' leases", async () => {
    const result = await h.as("owner", "select id from public.leases");
    expect(result.ok && result.rows.length).toBe(2);
  });

  it("the tenant sees only their own unit's lease", async () => {
    const result = await h.as<{ id: string; unit_id: string }>(
      "tenant",
      "select id, unit_id from public.leases",
    );
    expect(result.ok && result.rows.length).toBe(1);
    if (result.ok) expect(result.rows[0].unit_id).toBe(h.ids.unitA);
  });

  it.each(["family", "contractor", "stranger"] as const)(
    "%s sees no lease at all — leases carry rent and deposit",
    async (persona) => {
      const result = await h.as(persona, "select id from public.leases");
      expect(result.ok && result.rows.length).toBe(0);
    },
  );
});

describe("maintenance — the headline guarantee", () => {
  it("the tenant sees the request they filed", async () => {
    const result = await h.as(
      "tenant",
      "select id from public.maintenance_requests",
    );
    expect(result.ok && result.rows.length).toBe(1);
  });

  it("the tenant cannot mark their own request complete", async () => {
    const result = await h.as(
      "tenant",
      "update public.maintenance_requests set status = 'completed' where id = $1 returning id",
      [h.ids.request],
    );
    // Either the policy refuses the write, or it matches zero rows. Both are a
    // denial; a returned row would mean the guarantee is broken.
    expect(!result.ok || result.rows.length === 0).toBe(true);
  });

  it("the owner can advance the status", async () => {
    const result = await h.as(
      "owner",
      "update public.maintenance_requests set status = 'assigned' where id = $1 returning status",
      [h.ids.request],
    );
    expect(result.ok && result.rows.length).toBe(1);
  });
});

describe("privilege escalation", () => {
  it("a tenant cannot promote themselves to owner", async () => {
    const result = await h.as(
      "tenant",
      "update public.property_members set role = 'owner' where user_id = $1 returning role",
      [h.ids.tenant],
    );
    expect(!result.ok || result.rows.length === 0).toBe(true);
  });

  it("a stranger cannot create a property attributed to someone else", async () => {
    const result = await h.as(
      "stranger",
      "insert into public.properties (created_by, name, mode) values ($1, 'Hijack', 'home') returning id",
      [h.ids.owner],
    );
    expect(!result.ok || result.rows.length === 0).toBe(true);
  });
});

describe("data integrity", () => {
  it("rejects a second overlapping active lease on one unit", async () => {
    await h.db.exec("reset role");
    await expect(
      h.db.query(
        `insert into public.leases (property_id, unit_id, status, start_date, end_date,
           rent_amount_cents, rent_due_day, deposit_cents)
         values ($1, $2, 'active', current_date, current_date + 60, 100000, 1, 100000)`,
        [h.ids.property, h.ids.unitA],
      ),
    ).rejects.toThrow();
  });
});
