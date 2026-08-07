// @vitest-environment node
/**
 * RLS matrix — US4 maintenance + chat (T051, 0007_maintenance_chat.sql).
 *
 * The guarantees this suite exists to hold, in the order the spec makes them:
 *
 *   - a tenant sees requests for THEIR unit and nobody else's;
 *   - **a tenant cannot change `status`** — the headline promise of US4. They
 *     report, they talk, they do not mark their own leak fixed;
 *   - a linked contractor sees only what is assigned to them, may advance that
 *     work along assigned -> in_progress -> completed, and may not hand it to
 *     somebody else or re-price its urgency;
 *   - a non-participant cannot read a thread's messages, however senior they
 *     are elsewhere in the property;
 *   - a stranger sees nothing, anywhere.
 *
 * Plus the two structural claims the rest depends on: creating a request
 * creates its thread and seats the right people in it, and the status state
 * machine refuses to skip steps.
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
 * A denied write surfaces either as 42501 (policy WITH CHECK, or one of the
 * guard triggers) or as zero affected rows (USING filtered the target away).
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

/** An illegal state-machine step is a check violation, not a permission one. */
function expectTransitionRefused(result: {
  data: unknown;
  error: { code?: string; message: string } | null;
}): void {
  expect(result.error?.code).toBe("23514");
}

describe.skipIf(!ready)(
  "RLS matrix: maintenance_requests, threads, messages",
  { timeout: 60_000 },
  () => {
    let admin: TypedClient;
    let owner: TestUser;
    let manager: TestUser;
    let tenantA: TestUser; // scoped to unit A
    let tenantB: TestUser; // scoped to unit B
    let family: TestUser;
    let contractor: TestUser; // member AND linked to the contractors row
    let stranger: TestUser;

    let propertyId: string;
    let unitAId: string;
    let unitBId: string;
    let contractorId: string; // contractors.id (the owner's phonebook entry)

    let requestAId: string; // unit A, filed by tenantA
    let requestBId: string; // unit B, filed by tenantB
    let assignedId: string; // unit B, filed by owner, assigned to the contractor
    let threadAId: string; // request A's thread

    const e = (): RlsEnv => env as RlsEnv;

    /** Put the assigned request back to `assigned`, unassigned of history. */
    async function resetAssigned(): Promise<void> {
      await admin
        .from("maintenance_requests")
        .update({
          status: "assigned",
          priority: "medium",
          assigned_contractor_id: contractorId,
          completed_at: null,
        })
        .eq("id", assignedId);
    }

    beforeAll(async () => {
      admin = createAdminTestClient(e());
      [owner, manager, tenantA, tenantB, family, contractor, stranger] =
        await Promise.all(
          (
            [
              "m-owner",
              "m-manager",
              "m-tenant-a",
              "m-tenant-b",
              "m-family",
              "m-contractor",
              "m-stranger",
            ] as const
          ).map((label) => createTestUser(e(), admin, label)),
        );

      const { data: property, error: propertyError } = await owner.client
        .from("properties")
        .insert({
          name: "RLS Maintenance House",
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

      const { data: units, error: unitsError } = await admin
        .from("units")
        .insert([
          { property_id: propertyId, name: "Unit A" },
          { property_id: propertyId, name: "Unit B" },
        ])
        .select("id, name");
      if (unitsError || units?.length !== 2) {
        throw new Error(`fixture units insert failed: ${unitsError?.message}`);
      }
      unitAId = units.find((unit) => unit.name === "Unit A")!.id;
      unitBId = units.find((unit) => unit.name === "Unit B")!.id;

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
            user_id: tenantA.id,
            role: "tenant" as const,
            status: "active" as const,
            unit_id: unitAId,
            invited_by: owner.id,
          },
          {
            property_id: propertyId,
            user_id: tenantB.id,
            role: "tenant" as const,
            status: "active" as const,
            unit_id: unitBId,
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

      // The owner's phonebook entry, linked to the contractor's account —
      // linking is what turns "a name and a phone number" into someone who can
      // see and advance their own work.
      const { data: phonebook, error: contractorError } = await owner.client
        .from("contractors")
        .insert({
          owner_id: owner.id,
          name: "Beck Plumbing",
          trade: "Plumbing",
          linked_user_id: contractor.id,
        })
        .select("id")
        .single();
      if (contractorError || !phonebook) {
        throw new Error(
          `fixture contractor insert failed: ${contractorError?.message}`,
        );
      }
      contractorId = phonebook.id;

      // Filed by the tenants themselves — which also exercises the trigger
      // chain that creates the thread and seats its participants.
      const { data: requestA, error: requestAError } = await tenantA.client
        .from("maintenance_requests")
        .insert({
          property_id: propertyId,
          unit_id: unitAId,
          created_by: tenantA.id,
          title: "Kitchen tap dripping",
          description: "Drips even fully closed; damp patch underneath.",
        })
        .select("id, thread_id")
        .single();
      if (requestAError || !requestA) {
        throw new Error(
          `fixture request A insert failed: ${requestAError?.message}`,
        );
      }
      requestAId = requestA.id;
      threadAId = requestA.thread_id;

      const { data: requestB, error: requestBError } = await tenantB.client
        .from("maintenance_requests")
        .insert({
          property_id: propertyId,
          unit_id: unitBId,
          created_by: tenantB.id,
          title: "Bedroom radiator cold",
          description: "No heat since the weekend.",
        })
        .select("id")
        .single();
      if (requestBError || !requestB) {
        throw new Error(
          `fixture request B insert failed: ${requestBError?.message}`,
        );
      }
      requestBId = requestB.id;

      const { data: assigned, error: assignedError } = await owner.client
        .from("maintenance_requests")
        .insert({
          property_id: propertyId,
          unit_id: unitBId,
          created_by: owner.id,
          title: "Communal stair light out",
          description: "Second landing, fitting looks scorched.",
        })
        .select("id")
        .single();
      if (assignedError || !assigned) {
        throw new Error(
          `fixture assigned request insert failed: ${assignedError?.message}`,
        );
      }
      assignedId = assigned.id;

      // The owner's own path through the guard: status AND assignment, in one
      // update, open -> assigned.
      const { error: assignError } = await owner.client
        .from("maintenance_requests")
        .update({ status: "assigned", assigned_contractor_id: contractorId })
        .eq("id", assignedId);
      if (assignError) {
        throw new Error(`fixture assignment failed: ${assignError.message}`);
      }
    }, 180_000);

    afterAll(async () => {
      if (!admin) return;
      // Cascades through units, requests, threads, participants and messages.
      if (propertyId) await admin.from("properties").delete().eq("id", propertyId);
      await deleteTestUsers(admin, [
        owner,
        manager,
        tenantA,
        tenantB,
        family,
        contractor,
        stranger,
      ]);
    }, 180_000);

    // -----------------------------------------------------------------------
    // Creation wires the conversation up
    // -----------------------------------------------------------------------

    describe("a request arrives with its thread", () => {
      it("creating a request created a maintenance thread", async () => {
        const { data } = await admin
          .from("threads")
          .select("id, kind, property_id, title")
          .eq("id", threadAId);
        expect(data).toEqual([
          {
            id: threadAId,
            kind: "maintenance",
            property_id: propertyId,
            title: "Kitchen tap dripping",
          },
        ]);
      });

      it("the reporter and every owner|manager are seated in it", async () => {
        const { data } = await admin
          .from("thread_participants")
          .select("user_id")
          .eq("thread_id", threadAId);
        const seated = (data ?? []).map((row) => row.user_id).sort();
        expect(seated).toEqual([tenantA.id, owner.id, manager.id].sort());
      });

      it("the other unit's tenant was NOT seated", async () => {
        const { data } = await admin
          .from("thread_participants")
          .select("user_id")
          .eq("thread_id", threadAId)
          .eq("user_id", tenantB.id);
        expect(data).toEqual([]);
      });

      it("assigning the work seats the contractor in that request's thread", async () => {
        const { data: assignedRequest } = await admin
          .from("maintenance_requests")
          .select("thread_id")
          .eq("id", assignedId)
          .single();

        const { data } = await admin
          .from("thread_participants")
          .select("user_id")
          .eq("thread_id", assignedRequest!.thread_id)
          .eq("user_id", contractor.id);
        expect(data).toEqual([{ user_id: contractor.id }]);

        // ...and they can read and write in it, which is the whole point.
        const { data: readable, error } = await contractor.client
          .from("threads")
          .select("id")
          .eq("id", assignedRequest!.thread_id);
        expect(error).toBeNull();
        expect(readable).toHaveLength(1);
      });
    });

    // -----------------------------------------------------------------------
    // SELECT — who sees which requests
    // -----------------------------------------------------------------------

    describe("visibility", () => {
      it("owner and manager see every request on the property", async () => {
        for (const user of [owner, manager]) {
          const { data, error } = await user.client
            .from("maintenance_requests")
            .select("id")
            .eq("property_id", propertyId);
          expect(error).toBeNull();
          expect(data).toHaveLength(3);
        }
      });

      it("a tenant sees their own unit's requests and no others", async () => {
        const { data, error } = await tenantA.client
          .from("maintenance_requests")
          .select("id")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toEqual([{ id: requestAId }]);

        // Named directly, the other unit's request is still invisible.
        const { data: byId } = await tenantA.client
          .from("maintenance_requests")
          .select("id, description")
          .eq("id", requestBId);
        expect(byId).toEqual([]);
      });

      it("a linked contractor sees only what is assigned to them", async () => {
        const { data, error } = await contractor.client
          .from("maintenance_requests")
          .select("id")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toEqual([{ id: assignedId }]);
      });

      it("a family member sees nothing they did not report", async () => {
        const { data, error } = await family.client
          .from("maintenance_requests")
          .select("id")
          .eq("property_id", propertyId);
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });

      it("a stranger sees no requests at all", async () => {
        const { data, error } = await stranger.client
          .from("maintenance_requests")
          .select("id");
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });
    });

    // -----------------------------------------------------------------------
    // INSERT — reporting, and its unit scope
    // -----------------------------------------------------------------------

    describe("reporting", () => {
      it("a tenant cannot file a request against another unit", async () => {
        expectWriteDenied(
          await tenantA.client
            .from("maintenance_requests")
            .insert({
              property_id: propertyId,
              unit_id: unitBId,
              created_by: tenantA.id,
              title: "Not my unit",
              description: "Should never be accepted.",
            })
            .select(),
        );
      });

      it("a tenant cannot file a request under someone else's name", async () => {
        expectWriteDenied(
          await tenantA.client
            .from("maintenance_requests")
            .insert({
              property_id: propertyId,
              unit_id: unitAId,
              created_by: owner.id,
              title: "Filed as the owner",
              description: "Should never be accepted.",
            })
            .select(),
        );
      });

      it("a fresh request cannot arrive pre-assigned or pre-triaged", async () => {
        for (const forged of [
          { status: "in_progress" as const },
          { assigned_contractor_id: contractorId },
          { ai_triage: { urgency: "low" } },
          { completed_at: new Date().toISOString() },
        ]) {
          expectWriteDenied(
            await tenantA.client
              .from("maintenance_requests")
              .insert({
                property_id: propertyId,
                unit_id: unitAId,
                created_by: tenantA.id,
                title: "Forged",
                description: "Should never be accepted.",
                ...forged,
              })
              .select(),
          );
        }
      });

      it("a stranger cannot file a request at all", async () => {
        expectWriteDenied(
          await stranger.client
            .from("maintenance_requests")
            .insert({
              property_id: propertyId,
              created_by: stranger.id,
              title: "Not a member",
              description: "Should never be accepted.",
            })
            .select(),
        );
      });
    });

    // -----------------------------------------------------------------------
    // THE headline guarantee
    // -----------------------------------------------------------------------

    describe("a tenant cannot change the workflow", () => {
      it("a tenant CANNOT change the status of their own request", async () => {
        for (const status of [
          "assigned",
          "in_progress",
          "completed",
          "cancelled",
        ] as const) {
          expectWriteDenied(
            await tenantA.client
              .from("maintenance_requests")
              .update({ status })
              .eq("id", requestAId)
              .select(),
          );
        }

        const { data } = await admin
          .from("maintenance_requests")
          .select("status, completed_at")
          .eq("id", requestAId);
        expect(data).toEqual([{ status: "open", completed_at: null }]);
      });

      it("a tenant cannot re-price or assign their own request", async () => {
        expectWriteDenied(
          await tenantA.client
            .from("maintenance_requests")
            .update({ priority: "urgent" })
            .eq("id", requestAId)
            .select(),
        );
        expectWriteDenied(
          await tenantA.client
            .from("maintenance_requests")
            .update({ assigned_contractor_id: contractorId })
            .eq("id", requestAId)
            .select(),
        );

        const { data } = await admin
          .from("maintenance_requests")
          .select("priority, assigned_contractor_id")
          .eq("id", requestAId);
        expect(data).toEqual([
          { priority: "medium", assigned_contractor_id: null },
        ]);
      });

      it("a tenant cannot touch another unit's request", async () => {
        expectWriteDenied(
          await tenantA.client
            .from("maintenance_requests")
            .update({ status: "cancelled" })
            .eq("id", requestBId)
            .select(),
        );
      });

      it("a tenant cannot delete their own request", async () => {
        expectWriteDenied(
          await tenantA.client
            .from("maintenance_requests")
            .delete()
            .eq("id", requestAId)
            .select(),
        );

        const { data } = await admin
          .from("maintenance_requests")
          .select("id")
          .eq("id", requestAId);
        expect(data).toHaveLength(1);
      });
    });

    // -----------------------------------------------------------------------
    // The reporter's one-shot triage stamp (what makes /api/ai/triage work)
    // -----------------------------------------------------------------------

    describe("the triage stamp", () => {
      it("the reporter may write the triage result once, and only once", async () => {
        const triage = {
          category: "plumbing",
          urgency: "high",
          likely_cause: "Failed washer on the cold supply.",
          diy_feasible: false,
          suggested_next_steps: ["Close the isolating valve"],
          questions_for_reporter: ["Is the damp patch spreading?"],
        };

        const { data, error } = await tenantA.client
          .from("maintenance_requests")
          .update({ ai_triage: triage, category: "plumbing", priority: "high" })
          .eq("id", requestAId)
          .select("category, priority, status");
        expect(error).toBeNull();
        expect(data).toEqual([
          { category: "plumbing", priority: "high", status: "open" },
        ]);

        // The row now carries a triage, so the policy no longer matches it.
        expectWriteDenied(
          await tenantA.client
            .from("maintenance_requests")
            .update({ ai_triage: { urgency: "low" }, priority: "low" })
            .eq("id", requestAId)
            .select(),
        );
      });

      it("the stamp still cannot smuggle in a status change", async () => {
        // A second request so the one-shot window is open again.
        const { data: fresh } = await tenantA.client
          .from("maintenance_requests")
          .insert({
            property_id: propertyId,
            unit_id: unitAId,
            created_by: tenantA.id,
            title: "Hallway light flickering",
            description: "Flickers when the heating comes on.",
          })
          .select("id")
          .single();

        expectWriteDenied(
          await tenantA.client
            .from("maintenance_requests")
            .update({
              ai_triage: { urgency: "emergency" },
              status: "completed",
            })
            .eq("id", fresh!.id)
            .select(),
        );

        const { data } = await admin
          .from("maintenance_requests")
          .select("status, ai_triage")
          .eq("id", fresh!.id);
        expect(data).toEqual([{ status: "open", ai_triage: null }]);

        await admin.from("maintenance_requests").delete().eq("id", fresh!.id);
      });
    });

    // -----------------------------------------------------------------------
    // The assigned contractor
    // -----------------------------------------------------------------------

    describe("the assigned contractor", () => {
      it("may advance their own request, one step at a time", async () => {
        await resetAssigned();

        const { data: started, error: startError } = await contractor.client
          .from("maintenance_requests")
          .update({ status: "in_progress" })
          .eq("id", assignedId)
          .select("status");
        expect(startError).toBeNull();
        expect(started).toEqual([{ status: "in_progress" }]);

        const { data: done, error: doneError } = await contractor.client
          .from("maintenance_requests")
          .update({ status: "completed" })
          .eq("id", assignedId)
          .select("status");
        expect(doneError).toBeNull();
        expect(done).toEqual([{ status: "completed" }]);

        // completed_at is derived, never sent.
        const { data } = await admin
          .from("maintenance_requests")
          .select("completed_at")
          .eq("id", assignedId);
        expect(data?.[0]?.completed_at).not.toBeNull();
      });

      it("cannot skip from assigned straight to completed", async () => {
        await resetAssigned();
        // Refused by the workflow guard rather than the state machine: the
        // guard runs first and only ever hands the contractor the one step in
        // front of them.
        expectWriteDenied(
          await contractor.client
            .from("maintenance_requests")
            .update({ status: "completed" })
            .eq("id", assignedId)
            .select(),
        );

        const { data } = await admin
          .from("maintenance_requests")
          .select("status")
          .eq("id", assignedId);
        expect(data).toEqual([{ status: "assigned" }]);
      });

      it("cannot cancel, reassign, or re-price the work", async () => {
        await resetAssigned();

        expectWriteDenied(
          await contractor.client
            .from("maintenance_requests")
            .update({ status: "cancelled" })
            .eq("id", assignedId)
            .select(),
        );
        expectWriteDenied(
          await contractor.client
            .from("maintenance_requests")
            .update({ assigned_contractor_id: null })
            .eq("id", assignedId)
            .select(),
        );
        expectWriteDenied(
          await contractor.client
            .from("maintenance_requests")
            .update({ priority: "low" })
            .eq("id", assignedId)
            .select(),
        );

        const { data } = await admin
          .from("maintenance_requests")
          .select("status, priority, assigned_contractor_id")
          .eq("id", assignedId);
        expect(data).toEqual([
          {
            status: "assigned",
            priority: "medium",
            assigned_contractor_id: contractorId,
          },
        ]);
      });

      it("cannot advance somebody else's request", async () => {
        expectWriteDenied(
          await contractor.client
            .from("maintenance_requests")
            .update({ status: "assigned" })
            .eq("id", requestAId)
            .select(),
        );
      });
    });

    // -----------------------------------------------------------------------
    // The state machine, as the owner sees it
    // -----------------------------------------------------------------------

    describe("the state machine", () => {
      it("an owner cannot skip from open straight to completed", async () => {
        expectTransitionRefused(
          await owner.client
            .from("maintenance_requests")
            .update({ status: "completed" })
            .eq("id", requestAId)
            .select(),
        );
      });

      it("an owner cannot cancel a completed request", async () => {
        await resetAssigned();
        await admin
          .from("maintenance_requests")
          .update({ status: "completed" })
          .eq("id", assignedId);

        expectTransitionRefused(
          await owner.client
            .from("maintenance_requests")
            .update({ status: "cancelled" })
            .eq("id", assignedId)
            .select(),
        );
      });

      it("reopening a completed request clears completed_at", async () => {
        const { error } = await owner.client
          .from("maintenance_requests")
          .update({ status: "in_progress" })
          .eq("id", assignedId);
        expect(error).toBeNull();

        const { data } = await admin
          .from("maintenance_requests")
          .select("status, completed_at")
          .eq("id", assignedId);
        expect(data).toEqual([{ status: "in_progress", completed_at: null }]);

        await resetAssigned();
      });
    });

    // -----------------------------------------------------------------------
    // Threads and messages — participation is the only key
    // -----------------------------------------------------------------------

    describe("the conversation", () => {
      it("a participant can post, and the other participants can read it", async () => {
        const { error } = await owner.client
          .from("messages")
          .insert({
            thread_id: threadAId,
            sender_id: owner.id,
            body: "Thanks — sending someone Thursday morning.",
          });
        expect(error).toBeNull();

        for (const user of [owner, manager, tenantA]) {
          const { data, error: readError } = await user.client
            .from("messages")
            .select("body")
            .eq("thread_id", threadAId);
          expect(readError).toBeNull();
          expect(data).toHaveLength(1);
        }
      });

      it("a NON-PARTICIPANT cannot read the messages", async () => {
        for (const user of [tenantB, family, contractor, stranger]) {
          const { data, error } = await user.client
            .from("messages")
            .select("id, body")
            .eq("thread_id", threadAId);
          expect(error).toBeNull();
          expect(data).toEqual([]);
        }
      });

      it("a non-participant cannot post into the thread", async () => {
        for (const user of [tenantB, family, stranger]) {
          expectWriteDenied(
            await user.client
              .from("messages")
              .insert({
                thread_id: threadAId,
                sender_id: user.id,
                body: "Should never land.",
              })
              .select(),
          );
        }
      });

      it("a participant cannot post under someone else's name", async () => {
        expectWriteDenied(
          await tenantA.client
            .from("messages")
            .insert({
              thread_id: threadAId,
              sender_id: owner.id,
              body: "Signed, the landlord.",
            })
            .select(),
        );
      });

      it("nobody can edit or delete a sent message", async () => {
        const { data: sent } = await admin
          .from("messages")
          .select("id")
          .eq("thread_id", threadAId)
          .limit(1);
        const messageId = sent?.[0]?.id;
        expect(messageId).toBeTruthy();

        for (const user of [owner, manager, tenantA]) {
          expectWriteDenied(
            await user.client
              .from("messages")
              .update({ body: "Rewritten." })
              .eq("id", messageId!)
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("messages")
              .delete()
              .eq("id", messageId!)
              .select(),
          );
        }

        const { data } = await admin
          .from("messages")
          .select("body")
          .eq("id", messageId!);
        expect(data).toEqual([
          { body: "Thanks — sending someone Thursday morning." },
        ]);
      });

      it("a participant may stamp their own last_read_at and nothing else", async () => {
        const now = new Date().toISOString();
        const { data, error } = await tenantA.client
          .from("thread_participants")
          .update({ last_read_at: now })
          .eq("thread_id", threadAId)
          .eq("user_id", tenantA.id)
          .select("last_read_at");
        expect(error).toBeNull();
        expect(data).toHaveLength(1);

        // ...and cannot use that same door to walk into another thread.
        const { data: otherThread } = await admin
          .from("maintenance_requests")
          .select("thread_id")
          .eq("id", requestBId)
          .single();
        expectWriteDenied(
          await tenantA.client
            .from("thread_participants")
            .update({ thread_id: otherThread!.thread_id })
            .eq("thread_id", threadAId)
            .eq("user_id", tenantA.id)
            .select(),
        );
      });

      it("a stranger sees no threads and no participants", async () => {
        const { data: threads } = await stranger.client
          .from("threads")
          .select("id");
        expect(threads).toEqual([]);

        const { data: participants } = await stranger.client
          .from("thread_participants")
          .select("user_id");
        expect(participants).toEqual([]);
      });
    });
  },
);
