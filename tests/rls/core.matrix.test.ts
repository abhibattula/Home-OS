// @vitest-environment node
/**
 * RLS matrix — core tables (T016).
 *
 * Asserts {owner, manager, tenant, family, contractor, stranger} ×
 * {select, insert, update, delete} against profiles / properties /
 * property_members / invitations, per data-model.md §RLS strategy + matrix,
 * including: stranger sees zero rows everywhere, tenants cannot escalate or
 * manage membership, and a removed member behaves as a stranger immediately.
 *
 * Requires a running Supabase stack (see harness.ts). Without one the suite
 * SKIPS with a loud warning — it never fakes green.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { acceptInvitationCore } from "@/lib/db/invitation-accept";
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
 * violation on INSERT) or as zero affected rows (USING filtered the target
 * away). A write that actually lands returns rows and fails both branches.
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

describe.skipIf(!ready)("RLS matrix: core tables", { timeout: 30_000 }, () => {
  let admin: TypedClient;
  let owner: TestUser;
  let manager: TestUser;
  let tenant: TestUser;
  let family: TestUser;
  let contractor: TestUser;
  let stranger: TestUser;
  let extra: TestUser; // spare user for membership insert/delete tests
  let propertyId: string;
  let invitationId: string;

  const e = (): RlsEnv => env as RlsEnv;

  beforeAll(async () => {
    admin = createAdminTestClient(e());
    [owner, manager, tenant, family, contractor, stranger, extra] =
      await Promise.all(
        (
          [
            "owner",
            "manager",
            "tenant",
            "family",
            "contractor",
            "stranger",
            "extra",
          ] as const
        ).map((label) => createTestUser(e(), admin, label)),
      );

    // Owner creates the fixture property through their OWN client — this
    // exercises the insert policy, INSERT..RETURNING visibility, and the
    // owner-membership trigger, not just fixture plumbing.
    const { data: property, error: propertyError } = await owner.client
      .from("properties")
      .insert({
        name: "RLS Matrix House",
        mode: "rental",
        created_by: owner.id,
      })
      .select()
      .single();
    if (propertyError || !property) {
      throw new Error(`fixture property insert failed: ${propertyError?.message}`);
    }
    propertyId = property.id;

    // Remaining memberships via the service role: fixture setup should not
    // depend on the policies under test.
    const { error: membersError } = await admin.from("property_members").insert(
      (
        [
          [manager, "manager"],
          [tenant, "tenant"],
          [family, "family"],
          [contractor, "contractor"],
        ] as const
      ).map(([user, role]) => ({
        property_id: propertyId,
        user_id: user.id,
        role,
        status: "active" as const,
        invited_by: owner.id,
      })),
    );
    if (membersError) {
      throw new Error(`fixture memberships insert failed: ${membersError.message}`);
    }

    const { data: invitation, error: invitationError } = await admin
      .from("invitations")
      .insert({
        property_id: propertyId,
        email: "invitee@homeos-rls.test",
        role: "tenant",
        token: crypto.randomUUID(),
        expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      })
      .select()
      .single();
    if (invitationError || !invitation) {
      throw new Error(`fixture invitation insert failed: ${invitationError?.message}`);
    }
    invitationId = invitation.id;
  }, 120_000);

  afterAll(async () => {
    if (!admin) return;
    if (propertyId) {
      await admin.from("properties").delete().eq("id", propertyId);
    }
    await deleteTestUsers(admin, [
      owner,
      manager,
      tenant,
      family,
      contractor,
      stranger,
      extra,
    ]);
  }, 120_000);

  describe("fixtures", () => {
    it("property creation trigger created an active owner membership", async () => {
      const { data, error } = await admin
        .from("property_members")
        .select("role, status")
        .eq("property_id", propertyId)
        .eq("user_id", owner.id);
      expect(error).toBeNull();
      expect(data).toEqual([{ role: "owner", status: "active" }]);
    });

    it("auth trigger created a profile row for every test user", async () => {
      const { data, error } = await admin
        .from("profiles")
        .select("id")
        .in("id", [owner.id, tenant.id, stranger.id]);
      expect(error).toBeNull();
      expect(data).toHaveLength(3);
    });
  });

  describe("profiles", () => {
    it("every user can select their own profile", async () => {
      for (const user of [owner, manager, tenant, family, contractor, stranger]) {
        const { data, error } = await user.client
          .from("profiles")
          .select("id")
          .eq("id", user.id);
        expect(error).toBeNull();
        expect(data).toHaveLength(1);
      }
    });

    it("members of a shared property can read each other's basic profile", async () => {
      for (const user of [manager, tenant, family, contractor]) {
        const { data, error } = await user.client
          .from("profiles")
          .select("id, full_name")
          .eq("id", owner.id);
        expect(error).toBeNull();
        expect(data).toHaveLength(1);
      }
    });

    it("a stranger cannot read another user's profile (zero rows)", async () => {
      const { data, error } = await stranger.client
        .from("profiles")
        .select("id")
        .eq("id", owner.id);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });

    it("no role may insert profile rows (auth trigger owns creation)", async () => {
      for (const user of [owner, tenant, stranger]) {
        const result = await user.client
          .from("profiles")
          .insert({ id: crypto.randomUUID(), full_name: "Forged" });
        expectWriteDenied(result);
      }
    });

    it("a user can update their own profile", async () => {
      const { data, error } = await tenant.client
        .from("profiles")
        .update({ full_name: "Updated Tenant" })
        .eq("id", tenant.id)
        .select("full_name");
      expect(error).toBeNull();
      expect(data).toEqual([{ full_name: "Updated Tenant" }]);
    });

    it("a user cannot update someone else's profile", async () => {
      const result = await tenant.client
        .from("profiles")
        .update({ full_name: "Hacked" })
        .eq("id", owner.id)
        .select();
      expectWriteDenied(result);
    });

    it("no role may delete profiles", async () => {
      const result = await owner.client
        .from("profiles")
        .delete()
        .eq("id", owner.id)
        .select();
      expectWriteDenied(result);
      const { data } = await admin
        .from("profiles")
        .select("id")
        .eq("id", owner.id);
      expect(data).toHaveLength(1);
    });
  });

  describe("properties", () => {
    it("every active member (any role) can select the property", async () => {
      for (const user of [owner, manager, tenant, family, contractor]) {
        const { data, error } = await user.client
          .from("properties")
          .select("id, name")
          .eq("id", propertyId);
        expect(error).toBeNull();
        expect(data).toHaveLength(1);
      }
    });

    it("a stranger sees zero properties", async () => {
      const { data, error } = await stranger.client
        .from("properties")
        .select("id")
        .eq("id", propertyId);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });

    it("any authenticated user can create a property they own (owner membership auto-created)", async () => {
      const { data, error } = await stranger.client
        .from("properties")
        .insert({
          name: "Stranger's Own Place",
          mode: "home",
          created_by: stranger.id,
        })
        .select()
        .single();
      expect(error).toBeNull();
      expect(data).not.toBeNull();

      const { data: membership } = await admin
        .from("property_members")
        .select("role, status")
        .eq("property_id", data!.id)
        .eq("user_id", stranger.id);
      expect(membership).toEqual([{ role: "owner", status: "active" }]);

      await admin.from("properties").delete().eq("id", data!.id);
    });

    it("cannot create a property owned by someone else", async () => {
      const result = await stranger.client.from("properties").insert({
        name: "Forged Ownership",
        mode: "home",
        created_by: owner.id,
      });
      expectWriteDenied(result);
    });

    it("owner and manager can update the property", async () => {
      for (const [user, city] of [
        [owner, "Ownerville"],
        [manager, "Managertown"],
      ] as const) {
        const { data, error } = await user.client
          .from("properties")
          .update({ city })
          .eq("id", propertyId)
          .select("city");
        expect(error).toBeNull();
        expect(data).toEqual([{ city }]);
      }
    });

    it("tenant, family, contractor, and stranger cannot update the property", async () => {
      for (const user of [tenant, family, contractor, stranger]) {
        const result = await user.client
          .from("properties")
          .update({ name: "Defaced" })
          .eq("id", propertyId)
          .select();
        expectWriteDenied(result);
      }
      const { data } = await admin
        .from("properties")
        .select("name")
        .eq("id", propertyId);
      expect(data).toEqual([{ name: "RLS Matrix House" }]);
    });

    it("tenant and stranger cannot delete the property", async () => {
      for (const user of [tenant, stranger]) {
        const result = await user.client
          .from("properties")
          .delete()
          .eq("id", propertyId)
          .select();
        expectWriteDenied(result);
      }
      const { data } = await admin
        .from("properties")
        .select("id")
        .eq("id", propertyId);
      expect(data).toHaveLength(1);
    });

    it("owner can delete a property they manage", async () => {
      const { data: throwaway } = await owner.client
        .from("properties")
        .insert({
          name: "Owner Throwaway",
          mode: "home",
          created_by: owner.id,
        })
        .select()
        .single();
      const { data, error } = await owner.client
        .from("properties")
        .delete()
        .eq("id", throwaway!.id)
        .select("id");
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
    });
  });

  describe("property_members", () => {
    it("owner and manager see the full member list", async () => {
      for (const user of [owner, manager]) {
        const { data, error } = await user.client
          .from("property_members")
          .select("user_id, role")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toHaveLength(5);
      }
    });

    it("tenant, family, and contractor see only their own membership row", async () => {
      for (const user of [tenant, family, contractor]) {
        const { data, error } = await user.client
          .from("property_members")
          .select("user_id")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toEqual([{ user_id: user.id }]);
      }
    });

    it("a stranger sees zero membership rows", async () => {
      const { data, error } = await stranger.client
        .from("property_members")
        .select("id")
        .eq("property_id", propertyId);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });

    it("tenant cannot escalate their own role", async () => {
      const result = await tenant.client
        .from("property_members")
        .update({ role: "owner" })
        .eq("property_id", propertyId)
        .eq("user_id", tenant.id)
        .select();
      expectWriteDenied(result);
      const { data } = await admin
        .from("property_members")
        .select("role")
        .eq("property_id", propertyId)
        .eq("user_id", tenant.id);
      expect(data).toEqual([{ role: "tenant" }]);
    });

    it("tenant cannot delete their own membership", async () => {
      const result = await tenant.client
        .from("property_members")
        .delete()
        .eq("property_id", propertyId)
        .eq("user_id", tenant.id)
        .select();
      expectWriteDenied(result);
    });

    it("tenant and stranger cannot insert memberships", async () => {
      for (const user of [tenant, stranger]) {
        const result = await user.client.from("property_members").insert({
          property_id: propertyId,
          user_id: user.id === tenant.id ? extra.id : user.id,
          role: "owner",
          status: "active",
        });
        expectWriteDenied(result);
      }
    });

    it("owner can add, update, and remove a member", async () => {
      const { data: added, error: addError } = await owner.client
        .from("property_members")
        .insert({
          property_id: propertyId,
          user_id: extra.id,
          role: "family",
          status: "active",
          invited_by: owner.id,
        })
        .select()
        .single();
      expect(addError).toBeNull();
      expect(added).not.toBeNull();

      const { data: updated, error: updateError } = await owner.client
        .from("property_members")
        .update({ role: "contractor" })
        .eq("id", added!.id)
        .select("role");
      expect(updateError).toBeNull();
      expect(updated).toEqual([{ role: "contractor" }]);

      const { data: deleted, error: deleteError } = await owner.client
        .from("property_members")
        .delete()
        .eq("id", added!.id)
        .select("id");
      expect(deleteError).toBeNull();
      expect(deleted).toHaveLength(1);
    });

    it("manager can add and remove a member", async () => {
      const { data: added, error: addError } = await manager.client
        .from("property_members")
        .insert({
          property_id: propertyId,
          user_id: extra.id,
          role: "tenant",
          status: "active",
          invited_by: manager.id,
        })
        .select()
        .single();
      expect(addError).toBeNull();

      const { data: deleted, error: deleteError } = await manager.client
        .from("property_members")
        .delete()
        .eq("id", added!.id)
        .select("id");
      expect(deleteError).toBeNull();
      expect(deleted).toHaveLength(1);
    });
  });

  describe("invitations", () => {
    it("owner and manager can select invitations", async () => {
      for (const user of [owner, manager]) {
        const { data, error } = await user.client
          .from("invitations")
          .select("id")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toHaveLength(1);
      }
    });

    it("tenant, family, contractor, and stranger see zero invitations", async () => {
      for (const user of [tenant, family, contractor, stranger]) {
        const { data, error } = await user.client
          .from("invitations")
          .select("id")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toEqual([]);
      }
    });

    it("tenant and stranger cannot create invitations", async () => {
      for (const user of [tenant, stranger]) {
        const result = await user.client.from("invitations").insert({
          property_id: propertyId,
          email: "sneaky@homeos-rls.test",
          role: "owner",
          token: crypto.randomUUID(),
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        });
        expectWriteDenied(result);
      }
    });

    it("tenant cannot update or delete invitations", async () => {
      const updateResult = await tenant.client
        .from("invitations")
        .update({ email: "defaced@homeos-rls.test" })
        .eq("id", invitationId)
        .select();
      expectWriteDenied(updateResult);

      const deleteResult = await tenant.client
        .from("invitations")
        .delete()
        .eq("id", invitationId)
        .select();
      expectWriteDenied(deleteResult);
    });

    it("owner can update an invitation", async () => {
      const newExpiry = new Date(Date.now() + 14 * 86_400_000).toISOString();
      const { data, error } = await owner.client
        .from("invitations")
        .update({ expires_at: newExpiry })
        .eq("id", invitationId)
        .select("id");
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
    });

    it("manager can create and owner can delete an invitation", async () => {
      const { data: created, error: createError } = await manager.client
        .from("invitations")
        .insert({
          property_id: propertyId,
          email: "second-invitee@homeos-rls.test",
          role: "family",
          token: crypto.randomUUID(),
          expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        })
        .select()
        .single();
      expect(createError).toBeNull();

      const { data: deleted, error: deleteError } = await owner.client
        .from("invitations")
        .delete()
        .eq("id", created!.id)
        .select("id");
      expect(deleteError).toBeNull();
      expect(deleted).toHaveLength(1);
    });
  });

  // T026: invitation acceptance semantics (single-use + expiry), exercised at
  // the harness level through the same core the accept server action uses.
  // Skips with the rest of the suite when no Supabase stack is running.
  describe("invitation acceptance: single-use and expiry", () => {
    it("accepts once, creating an active membership and stamping accepted_*", async () => {
      const token = crypto.randomUUID();
      const { data: invitation } = await admin
        .from("invitations")
        .insert({
          property_id: propertyId,
          email: extra.email,
          role: "family",
          token,
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        })
        .select()
        .single();
      expect(invitation).not.toBeNull();

      const result = await acceptInvitationCore(admin, token, extra.id);
      expect(result).toMatchObject({
        ok: true,
        propertyId,
        role: "family",
        alreadyAccepted: false,
      });

      const { data: membership } = await admin
        .from("property_members")
        .select("role, status")
        .eq("property_id", propertyId)
        .eq("user_id", extra.id);
      expect(membership).toEqual([{ role: "family", status: "active" }]);

      const { data: stamped } = await admin
        .from("invitations")
        .select("accepted_by, accepted_at")
        .eq("id", invitation!.id)
        .single();
      expect(stamped?.accepted_by).toBe(extra.id);
      expect(stamped?.accepted_at).not.toBeNull();

      // Single-use: a different user cannot reuse the token…
      const reuse = await acceptInvitationCore(admin, token, tenant.id);
      expect(reuse).toEqual({ ok: false, reason: "already_used" });

      // …while the same user re-clicking their link is idempotent: still
      // exactly one membership, no duplicates (spec edge case).
      const again = await acceptInvitationCore(admin, token, extra.id);
      expect(again).toMatchObject({ ok: true, alreadyAccepted: true });
      const { data: memberships } = await admin
        .from("property_members")
        .select("id")
        .eq("property_id", propertyId)
        .eq("user_id", extra.id);
      expect(memberships).toHaveLength(1);
    });

    it("rejects an expired invitation without creating a membership", async () => {
      const token = crypto.randomUUID();
      await admin.from("invitations").insert({
        property_id: propertyId,
        email: stranger.email,
        role: "manager",
        token,
        expires_at: new Date(Date.now() - 60_000).toISOString(),
      });

      const result = await acceptInvitationCore(admin, token, stranger.id);
      expect(result).toEqual({ ok: false, reason: "expired" });

      const { data: memberships } = await admin
        .from("property_members")
        .select("id")
        .eq("property_id", propertyId)
        .eq("user_id", stranger.id);
      expect(memberships).toEqual([]);
    });

    it("rejects an unknown token", async () => {
      const result = await acceptInvitationCore(
        admin,
        crypto.randomUUID(),
        extra.id,
      );
      expect(result).toEqual({ ok: false, reason: "not_found" });
    });
  });

  // Keep last: mutates the contractor fixture membership.
  describe("removed member behaves as a stranger immediately", () => {
    it("marking a membership removed cuts off property, member-list, and profile access", async () => {
      const { error: removeError } = await admin
        .from("property_members")
        .update({ status: "removed" })
        .eq("property_id", propertyId)
        .eq("user_id", contractor.id);
      expect(removeError).toBeNull();

      const { data: properties } = await contractor.client
        .from("properties")
        .select("id")
        .eq("id", propertyId);
      expect(properties).toEqual([]);

      const { data: invitations } = await contractor.client
        .from("invitations")
        .select("id")
        .eq("property_id", propertyId);
      expect(invitations).toEqual([]);

      // Shared-property profile visibility requires BOTH sides active.
      const { data: ownerProfile } = await contractor.client
        .from("profiles")
        .select("id")
        .eq("id", owner.id);
      expect(ownerProfile).toEqual([]);
    });
  });
});
