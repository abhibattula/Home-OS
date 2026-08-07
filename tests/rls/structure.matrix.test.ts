// @vitest-environment node
/**
 * RLS matrix — US2 structure / assets / money tables (T030).
 *
 * Asserts {owner, manager, tenant(unit A), family, contractor, stranger} ×
 * {select, insert, update, delete} against units, rooms, leases,
 * lease_tenants, contractors (0004) and documents, appliances, warranties,
 * maintenance_schedules, expenses, tasks (0005), per data-model.md §RLS
 * strategy + matrix. Load-bearing cases called out by the contract:
 *   - a tenant reads their OWN unit's lease and never another unit's
 *   - a tenant cannot select expenses at all (the books are landlord-only)
 *   - a shared_with_tenants document is readable by a tenant, a private one is not
 *   - lease financial columns are denied to a tenant (policy first, trigger behind it)
 *   - an overlapping ACTIVE lease on the same unit is rejected by the DB (FR-009)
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
 * A denied write surfaces either as a 42501 error (missing grant / RLS
 * violation on INSERT, or a column-protection trigger) or as zero affected
 * rows (USING filtered the target away). A write that actually lands returns
 * rows and fails both branches.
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

describe.skipIf(!ready)(
  "RLS matrix: structure, assets, and money tables",
  { timeout: 60_000 },
  () => {
    let admin: TypedClient;
    let owner: TestUser;
    let manager: TestUser;
    let tenant: TestUser; // scoped to unit A
    let family: TestUser;
    let contractor: TestUser;
    let stranger: TestUser;

    let propertyId: string;
    let unitAId: string;
    let unitBId: string;
    let roomId: string;
    let leaseAId: string; // unit A — the tenant's lease
    let leaseBId: string; // unit B — must stay invisible to the tenant
    let leaseTenantAId: string;
    let leaseTenantBId: string;
    let ownerContractorId: string;
    let sharedDocId: string;
    let privateDocId: string;
    let applianceId: string;
    let warrantyId: string;
    let scheduleId: string;
    let expenseId: string;
    let taskId: string; // property task assigned to the tenant

    const e = (): RlsEnv => env as RlsEnv;

    beforeAll(async () => {
      admin = createAdminTestClient(e());
      [owner, manager, tenant, family, contractor, stranger] =
        await Promise.all(
          (
            [
              "s-owner",
              "s-manager",
              "s-tenant",
              "s-family",
              "s-contractor",
              "s-stranger",
            ] as const
          ).map((label) => createTestUser(e(), admin, label)),
        );

      // The owner creates the property through their own client (exercises the
      // insert policy + owner-membership trigger); everything else is fixture
      // plumbing via the service role so setup never depends on the policies
      // under test.
      const { data: property, error: propertyError } = await owner.client
        .from("properties")
        .insert({
          name: "RLS Structure House",
          mode: "rental",
          created_by: owner.id,
        })
        .select()
        .single();
      if (propertyError || !property) {
        throw new Error(
          `fixture property insert failed: ${propertyError?.message}`,
        );
      }
      propertyId = property.id;

      const { data: units, error: unitsError } = await admin
        .from("units")
        .insert([
          {
            property_id: propertyId,
            name: "Unit A",
            bedrooms: 2,
            bathrooms: 1.5,
            sqft: 900,
            market_rent_cents: 185_000,
          },
          {
            property_id: propertyId,
            name: "Unit B",
            bedrooms: 1,
            bathrooms: 1,
            sqft: 600,
            market_rent_cents: 140_000,
          },
        ])
        .select("id, name")
        .order("name");
      if (unitsError || units?.length !== 2) {
        throw new Error(`fixture units insert failed: ${unitsError?.message}`);
      }
      unitAId = units[0].id;
      unitBId = units[1].id;

      const { data: room, error: roomError } = await admin
        .from("rooms")
        .insert({ property_id: propertyId, name: "Kitchen", room_type: "kitchen" })
        .select("id")
        .single();
      if (roomError || !room) {
        throw new Error(`fixture room insert failed: ${roomError?.message}`);
      }
      roomId = room.id;

      const { error: membersError } = await admin
        .from("property_members")
        .insert([
          {
            property_id: propertyId,
            user_id: manager.id,
            role: "manager" as const,
            status: "active" as const,
            invited_by: owner.id,
          },
          {
            property_id: propertyId,
            user_id: tenant.id,
            role: "tenant" as const,
            status: "active" as const,
            unit_id: unitAId,
            invited_by: owner.id,
          },
          {
            property_id: propertyId,
            user_id: family.id,
            role: "family" as const,
            status: "active" as const,
            invited_by: owner.id,
          },
          {
            property_id: propertyId,
            user_id: contractor.id,
            role: "contractor" as const,
            status: "active" as const,
            invited_by: owner.id,
          },
        ]);
      if (membersError) {
        throw new Error(
          `fixture memberships insert failed: ${membersError.message}`,
        );
      }

      // Two ACTIVE leases with identical terms on DIFFERENT units — allowed,
      // and the setup for the unit-scoping assertions below.
      const { data: leases, error: leasesError } = await admin
        .from("leases")
        .insert([
          {
            property_id: propertyId,
            unit_id: unitAId,
            status: "active" as const,
            start_date: "2026-01-01",
            end_date: "2026-12-31",
            rent_amount_cents: 180_000,
            rent_due_day: 1,
            deposit_cents: 180_000,
          },
          {
            property_id: propertyId,
            unit_id: unitBId,
            status: "active" as const,
            start_date: "2026-01-01",
            end_date: "2026-12-31",
            rent_amount_cents: 140_000,
            rent_due_day: 5,
            deposit_cents: 140_000,
          },
        ])
        .select("id, unit_id");
      if (leasesError || leases?.length !== 2) {
        throw new Error(`fixture leases insert failed: ${leasesError?.message}`);
      }
      leaseAId = leases.find((l) => l.unit_id === unitAId)!.id;
      leaseBId = leases.find((l) => l.unit_id === unitBId)!.id;

      const { data: leaseTenants, error: leaseTenantsError } = await admin
        .from("lease_tenants")
        .insert([
          {
            lease_id: leaseAId,
            profile_id: tenant.id,
            display_name: "Tenant A",
            email: tenant.email,
            is_primary: true,
          },
          {
            lease_id: leaseBId,
            display_name: "Occupant B (no account)",
            is_primary: true,
          },
        ])
        .select("id, lease_id");
      if (leaseTenantsError || leaseTenants?.length !== 2) {
        throw new Error(
          `fixture lease_tenants insert failed: ${leaseTenantsError?.message}`,
        );
      }
      leaseTenantAId = leaseTenants.find((lt) => lt.lease_id === leaseAId)!.id;
      leaseTenantBId = leaseTenants.find((lt) => lt.lease_id === leaseBId)!.id;

      const { data: contractorRow, error: contractorError } = await admin
        .from("contractors")
        .insert({
          owner_id: owner.id,
          name: "Ace Plumbing",
          trade: "plumbing",
          phone: "+1-555-0100",
        })
        .select("id")
        .single();
      if (contractorError || !contractorRow) {
        throw new Error(
          `fixture contractor insert failed: ${contractorError?.message}`,
        );
      }
      ownerContractorId = contractorRow.id;

      const { data: docs, error: docsError } = await admin
        .from("documents")
        .insert([
          {
            property_id: propertyId,
            uploaded_by: owner.id,
            title: "House Rules (shared)",
            category: "other" as const,
            storage_path: `${propertyId}/house-rules.pdf`,
            mime_type: "application/pdf",
            shared_with_tenants: true,
          },
          {
            property_id: propertyId,
            uploaded_by: owner.id,
            title: "Mortgage Statement (private)",
            category: "tax" as const,
            storage_path: `${propertyId}/mortgage.pdf`,
            mime_type: "application/pdf",
            shared_with_tenants: false,
          },
        ])
        .select("id, shared_with_tenants");
      if (docsError || docs?.length !== 2) {
        throw new Error(`fixture documents insert failed: ${docsError?.message}`);
      }
      sharedDocId = docs.find((d) => d.shared_with_tenants)!.id;
      privateDocId = docs.find((d) => !d.shared_with_tenants)!.id;

      const { data: appliance, error: applianceError } = await admin
        .from("appliances")
        .insert({
          property_id: propertyId,
          room_id: roomId,
          unit_id: unitAId,
          name: "Water Heater",
          brand: "Rheem",
          purchase_date: "2020-04-01",
          purchase_price_cents: 120_000,
          expected_lifespan_years: 12,
        })
        .select("id")
        .single();
      if (applianceError || !appliance) {
        throw new Error(
          `fixture appliance insert failed: ${applianceError?.message}`,
        );
      }
      applianceId = appliance.id;

      const { data: warranty, error: warrantyError } = await admin
        .from("warranties")
        .insert({
          appliance_id: applianceId,
          provider: "Rheem Manufacturer",
          policy_number: "WH-2020-01",
          starts_on: "2020-04-01",
          expires_on: "2026-04-01",
        })
        .select("id")
        .single();
      if (warrantyError || !warranty) {
        throw new Error(
          `fixture warranty insert failed: ${warrantyError?.message}`,
        );
      }
      warrantyId = warranty.id;

      const { data: schedule, error: scheduleError } = await admin
        .from("maintenance_schedules")
        .insert({
          property_id: propertyId,
          appliance_id: applianceId,
          title: "Flush water heater",
          recurrence: "yearly" as const,
          next_due_on: "2026-10-01",
        })
        .select("id")
        .single();
      if (scheduleError || !schedule) {
        throw new Error(
          `fixture schedule insert failed: ${scheduleError?.message}`,
        );
      }
      scheduleId = schedule.id;

      const { data: expense, error: expenseError } = await admin
        .from("expenses")
        .insert({
          property_id: propertyId,
          unit_id: unitAId,
          kind: "expense" as const,
          category: "repairs",
          amount_cents: 45_000,
          incurred_on: "2026-03-14",
          vendor: "Ace Plumbing",
        })
        .select("id")
        .single();
      if (expenseError || !expense) {
        throw new Error(`fixture expense insert failed: ${expenseError?.message}`);
      }
      expenseId = expense.id;

      const { data: task, error: taskError } = await admin
        .from("tasks")
        .insert({
          property_id: propertyId,
          created_by: owner.id,
          assigned_to: tenant.id,
          title: "Replace smoke detector batteries",
          due_on: "2026-09-01",
        })
        .select("id")
        .single();
      if (taskError || !task) {
        throw new Error(`fixture task insert failed: ${taskError?.message}`);
      }
      taskId = task.id;
    }, 180_000);

    afterAll(async () => {
      if (!admin) return;
      if (propertyId) {
        // Cascades through units, rooms, leases, lease_tenants, documents,
        // appliances, warranties, schedules, expenses and property tasks.
        await admin.from("properties").delete().eq("id", propertyId);
      }
      await deleteTestUsers(admin, [
        owner,
        manager,
        tenant,
        family,
        contractor,
        stranger,
      ]);
    }, 180_000);

    // -----------------------------------------------------------------------
    // units / rooms — SELECT any active member, write owner|manager
    // -----------------------------------------------------------------------

    describe("units", () => {
      it("every active member (any role) can select units", async () => {
        for (const user of [owner, manager, tenant, family, contractor]) {
          const { data, error } = await user.client
            .from("units")
            .select("id, name")
            .eq("property_id", propertyId);
          expect(error).toBeNull();
          expect(data).toHaveLength(2);
        }
      });

      it("a stranger sees zero units", async () => {
        const { data, error } = await stranger.client
          .from("units")
          .select("id")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });

      it("owner and manager can insert, update, and delete a unit", async () => {
        for (const user of [owner, manager]) {
          const { data: created, error: insertError } = await user.client
            .from("units")
            .insert({ property_id: propertyId, name: `Scratch ${user.id.slice(0, 8)}` })
            .select("id")
            .single();
          expect(insertError).toBeNull();

          const { data: updated, error: updateError } = await user.client
            .from("units")
            .update({ market_rent_cents: 199_000 })
            .eq("id", created!.id)
            .select("market_rent_cents");
          expect(updateError).toBeNull();
          expect(updated).toEqual([{ market_rent_cents: 199_000 }]);

          const { data: deleted, error: deleteError } = await user.client
            .from("units")
            .delete()
            .eq("id", created!.id)
            .select("id");
          expect(deleteError).toBeNull();
          expect(deleted).toHaveLength(1);
        }
      });

      it("tenant, family, contractor, and stranger cannot write units", async () => {
        for (const user of [tenant, family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("units")
              .insert({ property_id: propertyId, name: "Forged Unit" })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("units")
              .update({ name: "Defaced" })
              .eq("id", unitAId)
              .select(),
          );
          expectWriteDenied(
            await user.client.from("units").delete().eq("id", unitAId).select(),
          );
        }
        const { data } = await admin
          .from("units")
          .select("name")
          .eq("id", unitAId);
        expect(data).toEqual([{ name: "Unit A" }]);
      });
    });

    describe("rooms", () => {
      it("every active member can select rooms; a stranger cannot", async () => {
        for (const user of [owner, manager, tenant, family, contractor]) {
          const { data, error } = await user.client
            .from("rooms")
            .select("id")
            .eq("property_id", propertyId);
          expect(error).toBeNull();
          expect(data).toHaveLength(1);
        }
        const { data } = await stranger.client
          .from("rooms")
          .select("id")
          .eq("property_id", propertyId);
        expect(data).toEqual([]);
      });

      it("owner can write rooms; tenant, family, contractor, and stranger cannot", async () => {
        const { data: created, error } = await owner.client
          .from("rooms")
          .insert({ property_id: propertyId, name: "Garage", room_type: "garage" })
          .select("id")
          .single();
        expect(error).toBeNull();
        await admin.from("rooms").delete().eq("id", created!.id);

        for (const user of [tenant, family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("rooms")
              .insert({ property_id: propertyId, name: "Forged Room" })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("rooms")
              .update({ name: "Defaced" })
              .eq("id", roomId)
              .select(),
          );
          expectWriteDenied(
            await user.client.from("rooms").delete().eq("id", roomId).select(),
          );
        }
      });
    });

    // -----------------------------------------------------------------------
    // leases — owner|manager full; tenant reads their own unit only
    // -----------------------------------------------------------------------

    describe("leases", () => {
      it("owner and manager see every lease of the property", async () => {
        for (const user of [owner, manager]) {
          const { data, error } = await user.client
            .from("leases")
            .select("id")
            .eq("property_id", propertyId);
          expect(error).toBeNull();
          expect(data).toHaveLength(2);
        }
      });

      it("a tenant reads their OWN unit's lease and never another unit's", async () => {
        const { data, error } = await tenant.client
          .from("leases")
          .select("id, unit_id, rent_amount_cents")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toHaveLength(1);
        expect(data![0].id).toBe(leaseAId);
        expect(data![0].unit_id).toBe(unitAId);

        // Explicitly targeting unit B's lease still returns nothing.
        const { data: otherUnit } = await tenant.client
          .from("leases")
          .select("id")
          .eq("id", leaseBId);
        expect(otherUnit).toEqual([]);
      });

      it("family, contractor, and stranger see zero leases (rent is landlord data)", async () => {
        // Tighter than the generic member-read pattern on purpose — see the
        // policy comment in 0004_structure.sql.
        for (const user of [family, contractor, stranger]) {
          const { data, error } = await user.client
            .from("leases")
            .select("id")
            .eq("property_id", propertyId);
          expect(error).toBeNull();
          expect(data).toEqual([]);
        }
      });

      it("owner and manager can create, update, and delete a lease", async () => {
        const { data: created, error: insertError } = await owner.client
          .from("leases")
          .insert({
            property_id: propertyId,
            unit_id: unitBId,
            status: "draft",
            start_date: "2028-01-01",
            end_date: "2028-12-31",
            rent_amount_cents: 150_000,
          })
          .select("id")
          .single();
        expect(insertError).toBeNull();

        const { data: updated, error: updateError } = await manager.client
          .from("leases")
          .update({ rent_amount_cents: 155_000 })
          .eq("id", created!.id)
          .select("rent_amount_cents");
        expect(updateError).toBeNull();
        expect(updated).toEqual([{ rent_amount_cents: 155_000 }]);

        const { data: deleted, error: deleteError } = await owner.client
          .from("leases")
          .delete()
          .eq("id", created!.id)
          .select("id");
        expect(deleteError).toBeNull();
        expect(deleted).toHaveLength(1);
      });

      it("tenant, family, contractor, and stranger cannot create leases", async () => {
        for (const user of [tenant, family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("leases")
              .insert({
                property_id: propertyId,
                unit_id: unitAId,
                start_date: "2029-01-01",
                end_date: "2029-12-31",
                rent_amount_cents: 1,
              })
              .select(),
          );
        }
      });

      it("a tenant cannot change lease financial columns", async () => {
        // Two lines of defence: no tenant UPDATE policy (zero rows), and
        // leases_guard_financial_columns behind it if that ever widens.
        expectWriteDenied(
          await tenant.client
            .from("leases")
            .update({ rent_amount_cents: 1 })
            .eq("id", leaseAId)
            .select(),
        );
        expectWriteDenied(
          await tenant.client
            .from("leases")
            .update({ end_date: "2030-12-31" })
            .eq("id", leaseAId)
            .select(),
        );

        const { data } = await admin
          .from("leases")
          .select("rent_amount_cents, end_date")
          .eq("id", leaseAId);
        expect(data).toEqual([
          { rent_amount_cents: 180_000, end_date: "2026-12-31" },
        ]);
      });

      it("an owner CAN change the financial columns (the trigger does not over-block)", async () => {
        const { data, error } = await owner.client
          .from("leases")
          .update({ rent_amount_cents: 181_000, late_fee_cents: 5_000 })
          .eq("id", leaseAId)
          .select("rent_amount_cents, late_fee_cents");
        expect(error).toBeNull();
        expect(data).toEqual([
          { rent_amount_cents: 181_000, late_fee_cents: 5_000 },
        ]);

        await admin
          .from("leases")
          .update({ rent_amount_cents: 180_000, late_fee_cents: 0 })
          .eq("id", leaseAId);
      });

      it("rejects a second ACTIVE lease overlapping the same unit (FR-009)", async () => {
        const { error } = await owner.client.from("leases").insert({
          property_id: propertyId,
          unit_id: unitAId,
          status: "active",
          start_date: "2026-06-01",
          end_date: "2027-05-31",
          rent_amount_cents: 190_000,
        });
        expect(error).not.toBeNull();
        expect(error!.code).toBe("23P01"); // exclusion_violation
      });

      it("allows the same overlapping term as a DRAFT, and an ACTIVE lease that does not overlap", async () => {
        const { data: draft, error: draftError } = await owner.client
          .from("leases")
          .insert({
            property_id: propertyId,
            unit_id: unitAId,
            status: "draft",
            start_date: "2026-06-01",
            end_date: "2027-05-31",
            rent_amount_cents: 190_000,
          })
          .select("id")
          .single();
        expect(draftError).toBeNull();
        await admin.from("leases").delete().eq("id", draft!.id);

        const { data: renewal, error: renewalError } = await owner.client
          .from("leases")
          .insert({
            property_id: propertyId,
            unit_id: unitAId,
            status: "active",
            start_date: "2027-01-01",
            end_date: "2027-12-31",
            rent_amount_cents: 190_000,
          })
          .select("id")
          .single();
        expect(renewalError).toBeNull();
        await admin.from("leases").delete().eq("id", renewal!.id);
      });
    });

    // -----------------------------------------------------------------------
    // lease_tenants — visibility follows the parent lease
    // -----------------------------------------------------------------------

    describe("lease_tenants", () => {
      it("owner and manager see every occupant row", async () => {
        for (const user of [owner, manager]) {
          const { data, error } = await user.client
            .from("lease_tenants")
            .select("id")
            .in("lease_id", [leaseAId, leaseBId]);
          expect(error).toBeNull();
          expect(data).toHaveLength(2);
        }
      });

      it("a tenant sees only the occupants of their own lease", async () => {
        const { data, error } = await tenant.client
          .from("lease_tenants")
          .select("id, lease_id")
          .in("lease_id", [leaseAId, leaseBId]);
        expect(error).toBeNull();
        expect(data).toEqual([{ id: leaseTenantAId, lease_id: leaseAId }]);
      });

      it("family, contractor, and stranger see zero occupant rows", async () => {
        for (const user of [family, contractor, stranger]) {
          const { data, error } = await user.client
            .from("lease_tenants")
            .select("id");
          expect(error).toBeNull();
          expect(data).toEqual([]);
        }
      });

      it("owner can add and remove an occupant; tenant and stranger cannot write", async () => {
        const { data: created, error: insertError } = await owner.client
          .from("lease_tenants")
          .insert({ lease_id: leaseAId, display_name: "Co-occupant" })
          .select("id")
          .single();
        expect(insertError).toBeNull();

        const { data: deleted, error: deleteError } = await manager.client
          .from("lease_tenants")
          .delete()
          .eq("id", created!.id)
          .select("id");
        expect(deleteError).toBeNull();
        expect(deleted).toHaveLength(1);

        for (const user of [tenant, family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("lease_tenants")
              .insert({ lease_id: leaseAId, display_name: "Forged" })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("lease_tenants")
              .update({ display_name: "Defaced" })
              .eq("id", leaseTenantAId)
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("lease_tenants")
              .delete()
              .eq("id", leaseTenantBId)
              .select(),
          );
        }
      });
    });

    // -----------------------------------------------------------------------
    // contractors — a personal phonebook (owner_id = auth.uid()), not shared
    // -----------------------------------------------------------------------

    describe("contractors", () => {
      it("only the user who entered a contractor can see it", async () => {
        const { data: mine, error } = await owner.client
          .from("contractors")
          .select("id")
          .eq("id", ownerContractorId);
        expect(error).toBeNull();
        expect(mine).toHaveLength(1);

        for (const user of [manager, tenant, family, contractor, stranger]) {
          const { data: theirs } = await user.client
            .from("contractors")
            .select("id")
            .eq("id", ownerContractorId);
          expect(theirs).toEqual([]);
        }
      });

      it("every user can keep their own phonebook", async () => {
        for (const user of [manager, tenant, stranger]) {
          const { data: created, error: insertError } = await user.client
            .from("contractors")
            .insert({ owner_id: user.id, name: "My Handyman", trade: "general" })
            .select("id")
            .single();
          expect(insertError).toBeNull();

          const { data: deleted, error: deleteError } = await user.client
            .from("contractors")
            .delete()
            .eq("id", created!.id)
            .select("id");
          expect(deleteError).toBeNull();
          expect(deleted).toHaveLength(1);
        }
      });

      it("nobody can create a contractor owned by someone else, or edit another's", async () => {
        for (const user of [manager, tenant, stranger]) {
          expectWriteDenied(
            await user.client
              .from("contractors")
              .insert({ owner_id: owner.id, name: "Forged Contact" })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("contractors")
              .update({ name: "Defaced" })
              .eq("id", ownerContractorId)
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("contractors")
              .delete()
              .eq("id", ownerContractorId)
              .select(),
          );
        }
        const { data } = await admin
          .from("contractors")
          .select("name")
          .eq("id", ownerContractorId);
        expect(data).toEqual([{ name: "Ace Plumbing" }]);
      });
    });

    // -----------------------------------------------------------------------
    // documents — owner|manager always; other members only once shared
    // -----------------------------------------------------------------------

    describe("documents", () => {
      it("owner and manager see both the shared and the private document", async () => {
        for (const user of [owner, manager]) {
          const { data, error } = await user.client
            .from("documents")
            .select("id")
            .eq("property_id", propertyId);
          expect(error).toBeNull();
          expect(data).toHaveLength(2);
        }
      });

      it("a shared_with_tenants document is readable by a tenant; a private one is not", async () => {
        for (const user of [tenant, family, contractor]) {
          const { data, error } = await user.client
            .from("documents")
            .select("id")
            .eq("property_id", propertyId);
          expect(error).toBeNull();
          expect(data).toEqual([{ id: sharedDocId }]);

          const { data: privateDoc } = await user.client
            .from("documents")
            .select("id")
            .eq("id", privateDocId);
          expect(privateDoc).toEqual([]);
        }
      });

      it("a stranger sees zero documents", async () => {
        const { data, error } = await stranger.client
          .from("documents")
          .select("id")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });

      it("any member may upload under their own name, and may edit or delete their own upload", async () => {
        const { data: created, error: insertError } = await tenant.client
          .from("documents")
          .insert({
            property_id: propertyId,
            uploaded_by: tenant.id,
            title: "Leak photo",
            category: "photo",
            storage_path: `${propertyId}/leak.webp`,
            mime_type: "image/webp",
          })
          .select("id")
          .single();
        expect(insertError).toBeNull();

        const { data: updated, error: updateError } = await tenant.client
          .from("documents")
          .update({ title: "Leak photo (kitchen)" })
          .eq("id", created!.id)
          .select("title");
        expect(updateError).toBeNull();
        expect(updated).toEqual([{ title: "Leak photo (kitchen)" }]);

        const { data: deleted, error: deleteError } = await tenant.client
          .from("documents")
          .delete()
          .eq("id", created!.id)
          .select("id");
        expect(deleteError).toBeNull();
        expect(deleted).toHaveLength(1);
      });

      it("a member cannot upload under someone else's name, and a stranger cannot upload at all", async () => {
        expectWriteDenied(
          await tenant.client
            .from("documents")
            .insert({
              property_id: propertyId,
              uploaded_by: owner.id,
              title: "Forged upload",
              storage_path: `${propertyId}/forged.pdf`,
            })
            .select(),
        );
        expectWriteDenied(
          await stranger.client
            .from("documents")
            .insert({
              property_id: propertyId,
              uploaded_by: stranger.id,
              title: "Outsider upload",
              storage_path: `${propertyId}/outsider.pdf`,
            })
            .select(),
        );
      });

      it("a tenant cannot edit or delete a landlord's document", async () => {
        for (const docId of [sharedDocId, privateDocId]) {
          expectWriteDenied(
            await tenant.client
              .from("documents")
              .update({ shared_with_tenants: true, title: "Defaced" })
              .eq("id", docId)
              .select(),
          );
          expectWriteDenied(
            await tenant.client
              .from("documents")
              .delete()
              .eq("id", docId)
              .select(),
          );
        }
        const { data } = await admin
          .from("documents")
          .select("id")
          .eq("property_id", propertyId);
        expect(data).toHaveLength(2);
      });
    });

    // -----------------------------------------------------------------------
    // appliances / warranties / maintenance_schedules — member read, owner|manager write
    // -----------------------------------------------------------------------

    describe("appliances, warranties, and maintenance_schedules", () => {
      it("every active member can read all three; a stranger reads none", async () => {
        for (const user of [owner, manager, tenant, family, contractor]) {
          const { data: appliances } = await user.client
            .from("appliances")
            .select("id")
            .eq("property_id", propertyId);
          expect(appliances).toHaveLength(1);

          const { data: warranties } = await user.client
            .from("warranties")
            .select("id")
            .eq("appliance_id", applianceId);
          expect(warranties).toHaveLength(1);

          const { data: schedules } = await user.client
            .from("maintenance_schedules")
            .select("id")
            .eq("property_id", propertyId);
          expect(schedules).toHaveLength(1);
        }

        const { data: strangerAppliances, error: applianceError } =
          await stranger.client.from("appliances").select("id");
        expect(applianceError).toBeNull();
        expect(strangerAppliances).toEqual([]);

        const { data: strangerWarranties, error: warrantyError } =
          await stranger.client.from("warranties").select("id");
        expect(warrantyError).toBeNull();
        expect(strangerWarranties).toEqual([]);

        const { data: strangerSchedules, error: scheduleError } =
          await stranger.client.from("maintenance_schedules").select("id");
        expect(scheduleError).toBeNull();
        expect(strangerSchedules).toEqual([]);
      });

      it("owner and manager can write all three", async () => {
        const { data: appliance, error: applianceError } = await manager.client
          .from("appliances")
          .insert({ property_id: propertyId, name: "Dishwasher" })
          .select("id")
          .single();
        expect(applianceError).toBeNull();

        const { data: warranty, error: warrantyError } = await owner.client
          .from("warranties")
          .insert({ appliance_id: appliance!.id, provider: "Bosch" })
          .select("id")
          .single();
        expect(warrantyError).toBeNull();

        const { error: updateError } = await manager.client
          .from("warranties")
          .update({ policy_number: "DW-1" })
          .eq("id", warranty!.id);
        expect(updateError).toBeNull();

        const { data: schedule, error: scheduleError } = await owner.client
          .from("maintenance_schedules")
          .insert({
            property_id: propertyId,
            appliance_id: appliance!.id,
            title: "Clean filter",
            recurrence: "quarterly",
            next_due_on: "2026-11-01",
          })
          .select("id")
          .single();
        expect(scheduleError).toBeNull();

        await admin.from("maintenance_schedules").delete().eq("id", schedule!.id);
        await admin.from("appliances").delete().eq("id", appliance!.id);
      });

      it("tenant, family, contractor, and stranger cannot write any of the three", async () => {
        for (const user of [tenant, family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("appliances")
              .insert({ property_id: propertyId, name: "Forged Appliance" })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("appliances")
              .update({ name: "Defaced" })
              .eq("id", applianceId)
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("appliances")
              .delete()
              .eq("id", applianceId)
              .select(),
          );

          expectWriteDenied(
            await user.client
              .from("warranties")
              .insert({ appliance_id: applianceId, provider: "Forged" })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("warranties")
              .update({ provider: "Defaced" })
              .eq("id", warrantyId)
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("warranties")
              .delete()
              .eq("id", warrantyId)
              .select(),
          );

          expectWriteDenied(
            await user.client
              .from("maintenance_schedules")
              .insert({
                property_id: propertyId,
                title: "Forged Schedule",
                next_due_on: "2026-12-01",
              })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("maintenance_schedules")
              .update({ title: "Defaced" })
              .eq("id", scheduleId)
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("maintenance_schedules")
              .delete()
              .eq("id", scheduleId)
              .select(),
          );
        }

        const { data } = await admin
          .from("appliances")
          .select("name")
          .eq("id", applianceId);
        expect(data).toEqual([{ name: "Water Heater" }]);
      });
    });

    // -----------------------------------------------------------------------
    // expenses — owner|manager only, every verb
    // -----------------------------------------------------------------------

    describe("expenses", () => {
      it("owner and manager can read the books", async () => {
        for (const user of [owner, manager]) {
          const { data, error } = await user.client
            .from("expenses")
            .select("id, amount_cents")
            .eq("property_id", propertyId);
          expect(error).toBeNull();
          expect(data).toEqual([{ id: expenseId, amount_cents: 45_000 }]);
        }
      });

      it("a tenant cannot select expenses AT ALL — nor can family, contractor, or a stranger", async () => {
        for (const user of [tenant, family, contractor, stranger]) {
          const { data, error } = await user.client.from("expenses").select("*");
          expect(error).toBeNull();
          expect(data).toEqual([]);

          const { data: targeted } = await user.client
            .from("expenses")
            .select("amount_cents")
            .eq("id", expenseId);
          expect(targeted).toEqual([]);
        }
      });

      it("owner and manager can write expenses", async () => {
        const { data: created, error: insertError } = await manager.client
          .from("expenses")
          .insert({
            property_id: propertyId,
            kind: "income",
            category: "rent",
            amount_cents: 180_000,
            incurred_on: "2026-04-01",
          })
          .select("id")
          .single();
        expect(insertError).toBeNull();

        const { data: updated, error: updateError } = await owner.client
          .from("expenses")
          .update({ amount_cents: 181_000 })
          .eq("id", created!.id)
          .select("amount_cents");
        expect(updateError).toBeNull();
        expect(updated).toEqual([{ amount_cents: 181_000 }]);

        const { data: deleted, error: deleteError } = await owner.client
          .from("expenses")
          .delete()
          .eq("id", created!.id)
          .select("id");
        expect(deleteError).toBeNull();
        expect(deleted).toHaveLength(1);
      });

      it("tenant, family, contractor, and stranger cannot write expenses", async () => {
        for (const user of [tenant, family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("expenses")
              .insert({
                property_id: propertyId,
                category: "forged",
                amount_cents: 1,
                incurred_on: "2026-04-01",
              })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("expenses")
              .update({ amount_cents: 1 })
              .eq("id", expenseId)
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("expenses")
              .delete()
              .eq("id", expenseId)
              .select(),
          );
        }
        const { data } = await admin
          .from("expenses")
          .select("amount_cents")
          .eq("id", expenseId);
        expect(data).toEqual([{ amount_cents: 45_000 }]);
      });
    });

    // -----------------------------------------------------------------------
    // tasks — member read, owner|manager write, assignee may only complete
    // -----------------------------------------------------------------------

    describe("tasks", () => {
      it("every active member of the property can read its tasks; a stranger cannot", async () => {
        for (const user of [owner, manager, tenant, family, contractor]) {
          const { data, error } = await user.client
            .from("tasks")
            .select("id")
            .eq("property_id", propertyId);
          expect(error).toBeNull();
          expect(data).toEqual([{ id: taskId }]);
        }
        const { data } = await stranger.client
          .from("tasks")
          .select("id")
          .eq("property_id", propertyId);
        expect(data).toEqual([]);
      });

      it("owner and manager can create, update, and delete property tasks", async () => {
        const { data: created, error: insertError } = await manager.client
          .from("tasks")
          .insert({
            property_id: propertyId,
            created_by: manager.id,
            title: "Service the boiler",
            due_on: "2026-10-15",
          })
          .select("id")
          .single();
        expect(insertError).toBeNull();

        const { data: updated, error: updateError } = await owner.client
          .from("tasks")
          .update({ title: "Service the boiler (autumn)" })
          .eq("id", created!.id)
          .select("title");
        expect(updateError).toBeNull();
        expect(updated).toEqual([{ title: "Service the boiler (autumn)" }]);

        const { data: deleted, error: deleteError } = await owner.client
          .from("tasks")
          .delete()
          .eq("id", created!.id)
          .select("id");
        expect(deleteError).toBeNull();
        expect(deleted).toHaveLength(1);
      });

      it("an assignee may tick their task off", async () => {
        const completedAt = new Date().toISOString();
        const { data, error } = await tenant.client
          .from("tasks")
          .update({ completed_at: completedAt })
          .eq("id", taskId)
          .select("completed_at");
        expect(error).toBeNull();
        expect(data).toHaveLength(1);
        expect(data![0].completed_at).not.toBeNull();

        await admin.from("tasks").update({ completed_at: null }).eq("id", taskId);
      });

      it("an assignee may change NOTHING else (column-protection trigger)", async () => {
        const attempts = [
          { title: "Hijacked" },
          { due_on: "2030-01-01" },
          { notes: "sneaky" },
          { assigned_to: null },
          { property_id: null },
        ] as const;

        for (const patch of attempts) {
          const result = await tenant.client
            .from("tasks")
            .update(patch)
            .eq("id", taskId)
            .select();
          expect(result.error).not.toBeNull();
          expect(result.error!.code).toBe("42501");
        }

        // The title case is the trigger talking (BEFORE UPDATE fires ahead of
        // the policy WITH CHECK), so its wording is asserted explicitly.
        const titleAttempt = await tenant.client
          .from("tasks")
          .update({ title: "Hijacked" })
          .eq("id", taskId)
          .select();
        expect(titleAttempt.error?.message).toContain("completed_at");

        const { data } = await admin
          .from("tasks")
          .select("title, due_on, assigned_to")
          .eq("id", taskId);
        expect(data).toEqual([
          {
            title: "Replace smoke detector batteries",
            due_on: "2026-09-01",
            assigned_to: tenant.id,
          },
        ]);
      });

      it("a non-assignee member cannot write property tasks, and an assignee cannot delete", async () => {
        for (const user of [family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("tasks")
              .insert({
                property_id: propertyId,
                created_by: user.id,
                title: "Forged Task",
              })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("tasks")
              .update({ title: "Defaced" })
              .eq("id", taskId)
              .select(),
          );
        }
        expectWriteDenied(
          await tenant.client.from("tasks").delete().eq("id", taskId).select(),
        );
      });

      it("a personal (property-less) task belongs to its creator alone", async () => {
        const { data: created, error: insertError } = await stranger.client
          .from("tasks")
          .insert({ created_by: stranger.id, title: "Buy a doormat" })
          .select("id")
          .single();
        expect(insertError).toBeNull();

        const { data: own } = await stranger.client
          .from("tasks")
          .select("id")
          .eq("id", created!.id);
        expect(own).toHaveLength(1);

        for (const user of [owner, manager, tenant]) {
          const { data: theirs } = await user.client
            .from("tasks")
            .select("id")
            .eq("id", created!.id);
          expect(theirs).toEqual([]);
        }

        // The creator owns it outright — the assignee guard does not apply.
        const { error: updateError } = await stranger.client
          .from("tasks")
          .update({ title: "Buy two doormats" })
          .eq("id", created!.id);
        expect(updateError).toBeNull();

        const { data: deleted, error: deleteError } = await stranger.client
          .from("tasks")
          .delete()
          .eq("id", created!.id)
          .select("id");
        expect(deleteError).toBeNull();
        expect(deleted).toHaveLength(1);
      });

      it("nobody can create a task attributed to someone else", async () => {
        expectWriteDenied(
          await tenant.client
            .from("tasks")
            .insert({ created_by: owner.id, title: "Forged personal task" })
            .select(),
        );
      });
    });

    // -----------------------------------------------------------------------
    // Keep last: a removed member loses everything immediately.
    // -----------------------------------------------------------------------

    describe("removed member behaves as a stranger immediately", () => {
      it("marking the tenant removed cuts off units, lease, shared documents, and tasks", async () => {
        const { error: removeError } = await admin
          .from("property_members")
          .update({ status: "removed" })
          .eq("property_id", propertyId)
          .eq("user_id", tenant.id);
        expect(removeError).toBeNull();

        const { data: units } = await tenant.client
          .from("units")
          .select("id")
          .eq("property_id", propertyId);
        expect(units).toEqual([]);

        const { data: rooms } = await tenant.client
          .from("rooms")
          .select("id")
          .eq("property_id", propertyId);
        expect(rooms).toEqual([]);

        const { data: leases } = await tenant.client
          .from("leases")
          .select("id")
          .eq("property_id", propertyId);
        expect(leases).toEqual([]);

        const { data: documents } = await tenant.client
          .from("documents")
          .select("id")
          .eq("property_id", propertyId);
        expect(documents).toEqual([]);

        const { data: leaseTenants } = await tenant.client
          .from("lease_tenants")
          .select("id");
        expect(leaseTenants).toEqual([]);

        // Still assigned, so the task itself stays visible — assignment is a
        // per-user grant, not a membership one. Nothing property-scoped is.
        const { data: tasks } = await tenant.client
          .from("tasks")
          .select("id")
          .eq("id", taskId);
        expect(tasks).toEqual([{ id: taskId }]);
      });
    });
  },
);
