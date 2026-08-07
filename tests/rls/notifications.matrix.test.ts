// @vitest-environment node
/**
 * RLS matrix — US5 `notifications`, `push_subscriptions` and the
 * `calendar_events` view (T058, 0008_calendar_notify.sql).
 *
 * Two guarantees are being asserted here, and they fail in different ways.
 *
 * 1. **An inbox belongs to one person.** `notifications` and
 *    `push_subscriptions` are scoped to `user_id = auth.uid()` for every verb,
 *    with no property widening at all — no owner|manager path, no "we share a
 *    property" path. A landlord cannot read a tenant's reminders and a tenant
 *    cannot post into a landlord's inbox. The push table matters more than it
 *    looks: an endpoint plus the VAPID keys is the ability to push to somebody
 *    else's phone.
 *
 * 2. **A view is not a hole in RLS.** `calendar_events` is SECURITY INVOKER, so
 *    each branch of its union is filtered by the underlying table's policies.
 *    A default (definer) view would run as postgres — the owner of every table
 *    it reads, and therefore exempt from all of them — and would hand a
 *    stranger the entire estate. The stranger test below is the one that would
 *    catch that regression.
 *
 * Requires a running Supabase stack (see harness.ts). Without one the suite
 * SKIPS with a loud warning — it never fakes green.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createAdminTestClient,
  createTestUser,
  deleteTestUsers,
  rlsPreflight,
  type RlsEnv,
  type TestUser,
  type TypedClient,
} from "./harness";

const { ready, env } = await rlsPreflight();

/**
 * A denied write surfaces either as 42501 (policy WITH CHECK or a guard
 * trigger) or as zero affected rows (USING filtered the target away).
 */
function expectWriteDenied(result: {
  data: unknown;
  error: { code?: string; message: string } | null;
}): void {
  if (result.error) {
    expect(result.error.code).toBe("42501");
  } else {
    expect(result.data ?? []).toEqual([]);
  }
}

/** Today and ten months out — the calendar fixtures need real dates. */
const TODAY = new Date().toISOString().slice(0, 10);
const IN_300_DAYS = new Date(Date.now() + 300 * 86_400_000)
  .toISOString()
  .slice(0, 10);

describe.skipIf(!ready)(
  "RLS matrix: notifications, push subscriptions, calendar",
  { timeout: 60_000 },
  () => {
    let admin: TypedClient;
    let owner: TestUser;
    let tenant: TestUser; // scoped to unit A
    let stranger: TestUser;

    let propertyId: string;
    let unitAId: string;
    let leaseId: string;
    let ownerNotificationId: string;
    let tenantNotificationId: string;

    const e = (): RlsEnv => env as RlsEnv;

    beforeAll(async () => {
      admin = createAdminTestClient(e());
      [owner, tenant, stranger] = await Promise.all(
        (["n-owner", "n-tenant", "n-stranger"] as const).map((label) =>
          createTestUser(e(), admin, label),
        ),
      );

      const { data: property, error: propertyError } = await owner.client
        .from("properties")
        .insert({
          name: "RLS Calendar House",
          mode: "rental",
          created_by: owner.id,
        })
        .select("id")
        .single();
      if (propertyError || !property) {
        throw new Error(
          `fixture property insert failed: ${propertyError?.message}`,
        );
      }
      propertyId = property.id;

      const { data: unit, error: unitError } = await admin
        .from("units")
        .insert({ property_id: propertyId, name: "Unit A" })
        .select("id")
        .single();
      if (unitError || !unit) {
        throw new Error(`fixture unit insert failed: ${unitError?.message}`);
      }
      unitAId = unit.id;

      const { error: memberError } = await admin
        .from("property_members")
        .insert({
          property_id: propertyId,
          user_id: tenant.id,
          role: "tenant" as const,
          status: "active" as const,
          unit_id: unitAId,
          invited_by: owner.id,
        });
      if (memberError) {
        throw new Error(`fixture membership insert failed: ${memberError.message}`);
      }

      // An active lease: rent projection + a lease-end row in the calendar.
      const { data: lease, error: leaseError } = await admin
        .from("leases")
        .insert({
          property_id: propertyId,
          unit_id: unitAId,
          status: "active" as const,
          start_date: TODAY,
          end_date: IN_300_DAYS,
          rent_amount_cents: 185_000,
          rent_due_day: 1,
        })
        .select("id")
        .single();
      if (leaseError || !lease) {
        throw new Error(`fixture lease insert failed: ${leaseError?.message}`);
      }
      leaseId = lease.id;

      const { error: scheduleError } = await admin
        .from("maintenance_schedules")
        .insert({
          property_id: propertyId,
          title: "Service the boiler",
          recurrence: "yearly" as const,
          next_due_on: IN_300_DAYS,
        });
      if (scheduleError) {
        throw new Error(`fixture schedule insert failed: ${scheduleError.message}`);
      }

      const { data: notifications, error: notificationError } = await admin
        .from("notifications")
        .insert([
          {
            user_id: owner.id,
            property_id: propertyId,
            type: "lease_ending",
            title: "Lease ends in 90 days",
            link_path: `/properties/${propertyId}/leases/${lease.id}`,
            dedupe_key: `lease_ending:${lease.id}:90`,
          },
          {
            user_id: tenant.id,
            property_id: propertyId,
            type: "rent_due",
            title: "Rent is due tomorrow",
            link_path: `/portal/${propertyId}/lease`,
            dedupe_key: `rent_due:${lease.id}:${TODAY}`,
          },
        ])
        .select("id, user_id");
      if (notificationError || notifications?.length !== 2) {
        throw new Error(
          `fixture notifications insert failed: ${notificationError?.message}`,
        );
      }
      ownerNotificationId = notifications.find((n) => n.user_id === owner.id)!.id;
      tenantNotificationId = notifications.find(
        (n) => n.user_id === tenant.id,
      )!.id;

      const { error: pushError } = await admin
        .from("push_subscriptions")
        .insert([
          {
            user_id: owner.id,
            endpoint: `https://push.test/owner-${crypto.randomUUID()}`,
            p256dh: "owner-p256dh",
            auth: "owner-auth",
          },
          {
            user_id: tenant.id,
            endpoint: `https://push.test/tenant-${crypto.randomUUID()}`,
            p256dh: "tenant-p256dh",
            auth: "tenant-auth",
          },
        ]);
      if (pushError) {
        throw new Error(`fixture push insert failed: ${pushError.message}`);
      }
    }, 180_000);

    afterAll(async () => {
      if (!admin) return;
      if (propertyId) await admin.from("properties").delete().eq("id", propertyId);
      // Notifications and push rows cascade with their profiles.
      await deleteTestUsers(admin, [owner, tenant, stranger]);
    }, 180_000);

    // -----------------------------------------------------------------------
    // notifications — one inbox, one person
    // -----------------------------------------------------------------------

    describe("notifications", () => {
      it("a user reads their own notifications and nobody else's", async () => {
        const { data: mine, error } = await owner.client
          .from("notifications")
          .select("id, user_id");
        expect(error).toBeNull();
        expect(mine).toEqual([{ id: ownerNotificationId, user_id: owner.id }]);

        const { data: theirs } = await tenant.client
          .from("notifications")
          .select("id, user_id");
        expect(theirs).toEqual([
          { id: tenantNotificationId, user_id: tenant.id },
        ]);
      });

      it("the property's OWNER cannot read a tenant's notification", async () => {
        // There is deliberately no owner|manager widening: sharing a property
        // does not make somebody's inbox yours.
        const { data, error } = await owner.client
          .from("notifications")
          .select("id, title")
          .eq("id", tenantNotificationId);
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });

      it("a stranger reads no notifications at all", async () => {
        const { data, error } = await stranger.client
          .from("notifications")
          .select("id");
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });

      it("nobody can insert a notification addressed to somebody else", async () => {
        for (const [actor, victim] of [
          [owner, tenant],
          [tenant, owner],
          [stranger, owner],
        ] as const) {
          expectWriteDenied(
            await actor.client
              .from("notifications")
              .insert({
                user_id: victim.id,
                property_id: propertyId,
                type: "maintenance_emergency",
                title: "Ignore your landlord",
              })
              .select(),
          );
        }

        const { count } = await admin
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("property_id", propertyId);
        expect(count).toBe(2);
      });

      it("a user may mark their own notification read", async () => {
        const readAt = new Date().toISOString();
        const { data, error } = await owner.client
          .from("notifications")
          .update({ read_at: readAt })
          .eq("id", ownerNotificationId)
          .select("id, read_at");
        expect(error).toBeNull();
        expect(data).toHaveLength(1);
        expect(data?.[0].read_at).not.toBeNull();

        await admin
          .from("notifications")
          .update({ read_at: null })
          .eq("id", ownerNotificationId);
      });

      it("a notification is a record — only read_at may be changed", async () => {
        for (const forged of [
          { title: "Rent already paid, relax" },
          { link_path: "https://phish.test" },
          { email_sent_at: new Date().toISOString() },
          { user_id: tenant.id },
          { property_id: null },
        ]) {
          expectWriteDenied(
            await owner.client
              .from("notifications")
              .update(forged)
              .eq("id", ownerNotificationId)
              .select(),
          );
        }

        const { data } = await admin
          .from("notifications")
          .select("user_id, title, email_sent_at")
          .eq("id", ownerNotificationId);
        expect(data).toEqual([
          {
            user_id: owner.id,
            title: "Lease ends in 90 days",
            email_sent_at: null,
          },
        ]);
      });

      it("a user cannot delete somebody else's notification, only their own", async () => {
        expectWriteDenied(
          await owner.client
            .from("notifications")
            .delete()
            .eq("id", tenantNotificationId)
            .select(),
        );

        const { data: still } = await admin
          .from("notifications")
          .select("id")
          .eq("id", tenantNotificationId);
        expect(still).toHaveLength(1);
      });
    });

    // -----------------------------------------------------------------------
    // push_subscriptions — an endpoint is a capability, not metadata
    // -----------------------------------------------------------------------

    describe("push subscriptions", () => {
      it("a user sees only their own devices", async () => {
        for (const user of [owner, tenant]) {
          const { data, error } = await user.client
            .from("push_subscriptions")
            .select("user_id");
          expect(error).toBeNull();
          expect(data).toEqual([{ user_id: user.id }]);
        }
      });

      it("a stranger sees none, and neither does the property's owner", async () => {
        const { data: none } = await stranger.client
          .from("push_subscriptions")
          .select("id");
        expect(none).toEqual([]);

        const { data: notTheTenants } = await owner.client
          .from("push_subscriptions")
          .select("endpoint")
          .eq("user_id", tenant.id);
        expect(notTheTenants).toEqual([]);
      });

      it("nobody can register a device under somebody else's name", async () => {
        expectWriteDenied(
          await owner.client
            .from("push_subscriptions")
            .insert({
              user_id: tenant.id,
              endpoint: `https://push.test/forged-${crypto.randomUUID()}`,
              p256dh: "forged",
              auth: "forged",
            })
            .select(),
        );
      });

      it("a user may register and remove their own device", async () => {
        const endpoint = `https://push.test/self-${crypto.randomUUID()}`;
        const { data, error } = await tenant.client
          .from("push_subscriptions")
          .insert({
            user_id: tenant.id,
            endpoint,
            p256dh: "self",
            auth: "self",
            user_agent: "Vitest",
          })
          .select("id");
        expect(error).toBeNull();
        expect(data).toHaveLength(1);

        const { data: removed } = await tenant.client
          .from("push_subscriptions")
          .delete()
          .eq("id", data![0].id)
          .select("id");
        expect(removed).toHaveLength(1);
      });
    });

    // -----------------------------------------------------------------------
    // calendar_events — SECURITY INVOKER, so property membership decides
    // -----------------------------------------------------------------------

    describe("calendar_events", () => {
      it("the owner sees their property's dated facts, rent projection included", async () => {
        const { data, error } = await owner.client
          .from("calendar_events")
          .select("source, source_id, property_id, date, kind")
          .eq("property_id", propertyId);
        expect(error).toBeNull();

        const kinds = new Set((data ?? []).map((row) => row.kind));
        expect(kinds.has("rent")).toBe(true);
        expect(kinds.has("lease_end")).toBe(true);
        expect(kinds.has("maintenance")).toBe(true);

        // The projection is bounded and monthly: a ten-month term inside the
        // 3-back/12-forward window is on the order of a dozen rent rows, never
        // an unbounded series.
        const rent = (data ?? []).filter((row) => row.kind === "rent");
        expect(rent.length).toBeGreaterThan(0);
        expect(rent.length).toBeLessThanOrEqual(16);
        expect(rent.every((row) => row.source_id === leaseId)).toBe(true);
      });

      it("the tenant of the unit sees their own lease's dates", async () => {
        const { data, error } = await tenant.client
          .from("calendar_events")
          .select("kind, source_id")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(
          (data ?? []).some(
            (row) => row.kind === "rent" && row.source_id === leaseId,
          ),
        ).toBe(true);
      });

      it("a stranger sees ZERO rows — the view is not a hole in RLS", async () => {
        const { data, error } = await stranger.client
          .from("calendar_events")
          .select("source, source_id, property_id, date, kind");
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });

      it("a removed member immediately stops seeing the calendar", async () => {
        await admin
          .from("property_members")
          .update({ status: "removed" })
          .eq("property_id", propertyId)
          .eq("user_id", tenant.id);

        const { data } = await tenant.client
          .from("calendar_events")
          .select("kind")
          .eq("property_id", propertyId);
        expect(data).toEqual([]);

        await admin
          .from("property_members")
          .update({ status: "active" })
          .eq("property_id", propertyId)
          .eq("user_id", tenant.id);
      });
    });
  },
);
