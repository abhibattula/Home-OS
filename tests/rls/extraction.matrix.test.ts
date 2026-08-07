// @vitest-environment node
/**
 * RLS matrix — US3 `extraction_jobs` (T041 carry-over, 0006_jobs.sql).
 *
 * A job row is not metadata: `result` holds the rent, the deposit, the late
 * fee and the term dates the reader pulled out of the PDF. So its visibility
 * follows the document's exactly — never wider — and the state machine is
 * split three ways: the app may enqueue and re-queue, and nothing else; the
 * worker (service role) owns status, model, result and error.
 *
 * The cases the contract calls out:
 *   - owner|manager read every job over their property's documents
 *   - a tenant CANNOT read a job whose document is not shared with them
 *   - a tenant CAN read a job whose document is shared (the rule is the
 *     document's, not a second rule invented for jobs)
 *   - a stranger reads nothing
 *   - only owner|manager may re-queue a FAILED job, and only to `queued`
 *   - nobody but the service role may write `result` or flip a job to
 *     `succeeded` — that is the whole reason the app can trust the result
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
 * A denied write surfaces either as 42501 (policy WITH CHECK or the guard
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

/** What a lease extraction leaves behind — abbreviated, but the shape is real. */
const RESULT = {
  rent_amount_cents: {
    value: 185_000,
    confidence: "high",
    citation: { page: 1, quote: "Monthly rent of $1,850.00" },
  },
};

describe.skipIf(!ready)(
  "RLS matrix: extraction_jobs",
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
    let sharedDocId: string; // shared_with_tenants = true
    let privateDocId: string; // owner|manager only
    let sharedJobId: string; // job over the shared document
    let privateJobId: string; // job over the private document — the sensitive one

    const e = (): RlsEnv => env as RlsEnv;

    /** A fresh failed job on the private document, for the retry cases. */
    async function makeFailedJob(): Promise<string> {
      const { data, error } = await admin
        .from("extraction_jobs")
        .insert({
          document_id: privateDocId,
          job_type: "lease_extraction" as const,
          status: "failed" as const,
          attempt_count: 2,
          error: "The model did not return an extraction object.",
          started_at: new Date().toISOString(),
          finished_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (error || !data) {
        throw new Error(`fixture failed-job insert failed: ${error?.message}`);
      }
      return data.id;
    }

    beforeAll(async () => {
      admin = createAdminTestClient(e());
      [owner, manager, tenant, family, contractor, stranger] =
        await Promise.all(
          (
            [
              "j-owner",
              "j-manager",
              "j-tenant",
              "j-family",
              "j-contractor",
              "j-stranger",
            ] as const
          ).map((label) => createTestUser(e(), admin, label)),
        );

      const { data: property, error: propertyError } = await owner.client
        .from("properties")
        .insert({
          name: "RLS Extraction House",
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
            title: "Signed Lease (private)",
            category: "lease" as const,
            storage_path: `${propertyId}/lease.pdf`,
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

      const { data: jobs, error: jobsError } = await admin
        .from("extraction_jobs")
        .insert([
          {
            document_id: sharedDocId,
            job_type: "doc_summary" as const,
            status: "succeeded" as const,
            model: "mock",
            result: { summary: "House rules for the building.", facts: "" },
            finished_at: new Date().toISOString(),
          },
          {
            document_id: privateDocId,
            job_type: "lease_extraction" as const,
            status: "succeeded" as const,
            model: "mock",
            result: RESULT,
            finished_at: new Date().toISOString(),
          },
        ])
        .select("id, document_id");
      if (jobsError || jobs?.length !== 2) {
        throw new Error(`fixture jobs insert failed: ${jobsError?.message}`);
      }
      sharedJobId = jobs.find((j) => j.document_id === sharedDocId)!.id;
      privateJobId = jobs.find((j) => j.document_id === privateDocId)!.id;
    }, 180_000);

    afterAll(async () => {
      if (!admin) return;
      // Cascades through documents and their extraction jobs.
      if (propertyId) await admin.from("properties").delete().eq("id", propertyId);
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
    // SELECT — a job is exactly as visible as its document
    // -----------------------------------------------------------------------

    describe("visibility", () => {
      it("owner and manager read every job over their property's documents", async () => {
        for (const user of [owner, manager]) {
          const { data, error } = await user.client
            .from("extraction_jobs")
            .select("id")
            .in("document_id", [sharedDocId, privateDocId]);
          expect(error).toBeNull();
          expect(data).toHaveLength(2);
        }
      });

      it("a tenant CANNOT read the job over a document that is not shared", async () => {
        // The result carries the lease financials, so this is the case that
        // matters: the PDF is hidden and the reading of it must be too.
        const { data, error } = await tenant.client
          .from("extraction_jobs")
          .select("id, result")
          .eq("id", privateJobId);
        expect(error).toBeNull();
        expect(data).toEqual([]);

        // Nor by any other route into the same row.
        const { data: byDocument } = await tenant.client
          .from("extraction_jobs")
          .select("id")
          .eq("document_id", privateDocId);
        expect(byDocument).toEqual([]);
      });

      it("a tenant CAN read the job over a shared document (same rule as the file)", async () => {
        const { data, error } = await tenant.client
          .from("extraction_jobs")
          .select("id")
          .eq("document_id", sharedDocId);
        expect(error).toBeNull();
        expect(data).toEqual([{ id: sharedJobId }]);
      });

      it("family and contractor see the shared job and nothing else", async () => {
        for (const user of [family, contractor]) {
          const { data, error } = await user.client
            .from("extraction_jobs")
            .select("id")
            .in("document_id", [sharedDocId, privateDocId]);
          expect(error).toBeNull();
          expect(data).toEqual([{ id: sharedJobId }]);
        }
      });

      it("a stranger reads no jobs at all", async () => {
        const { data, error } = await stranger.client
          .from("extraction_jobs")
          .select("id");
        expect(error).toBeNull();
        expect(data).toEqual([]);
      });

      it("un-sharing a document immediately hides its job", async () => {
        await admin
          .from("documents")
          .update({ shared_with_tenants: false })
          .eq("id", sharedDocId);

        const { data } = await tenant.client
          .from("extraction_jobs")
          .select("id")
          .eq("id", sharedJobId);
        expect(data).toEqual([]);

        await admin
          .from("documents")
          .update({ shared_with_tenants: true })
          .eq("id", sharedDocId);
      });
    });

    // -----------------------------------------------------------------------
    // INSERT — owner|manager may enqueue, and only a genuinely fresh job
    // -----------------------------------------------------------------------

    describe("enqueueing", () => {
      it("owner and manager can enqueue a fresh job", async () => {
        for (const user of [owner, manager]) {
          const { data, error } = await user.client
            .from("extraction_jobs")
            .insert({
              document_id: privateDocId,
              job_type: "lease_extraction" as const,
            })
            .select("id, status, attempt_count")
            .single();
          expect(error).toBeNull();
          expect(data?.status).toBe("queued");
          expect(data?.attempt_count).toBe(0);
          await admin.from("extraction_jobs").delete().eq("id", data!.id);
        }
      });

      it("an enqueue cannot smuggle in a result or a finished status", async () => {
        for (const forged of [
          { status: "succeeded" as const },
          { result: RESULT },
          { attempt_count: 3 },
          { error: "already failed, honest" },
        ]) {
          expectWriteDenied(
            await owner.client
              .from("extraction_jobs")
              .insert({
                document_id: privateDocId,
                job_type: "lease_extraction" as const,
                ...forged,
              })
              .select(),
          );
        }
      });

      it("tenant, family, contractor, and stranger cannot enqueue — even on a shared document", async () => {
        for (const user of [tenant, family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("extraction_jobs")
              .insert({
                document_id: sharedDocId,
                job_type: "doc_summary" as const,
              })
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("extraction_jobs")
              .insert({
                document_id: privateDocId,
                job_type: "lease_extraction" as const,
              })
              .select(),
          );
        }
      });
    });

    // -----------------------------------------------------------------------
    // UPDATE — the retry, and nothing else
    // -----------------------------------------------------------------------

    describe("re-queueing a failed job", () => {
      it("owner and manager may re-queue, and the retry hands back the attempts", async () => {
        for (const user of [owner, manager]) {
          const jobId = await makeFailedJob();
          const { data, error } = await user.client
            .from("extraction_jobs")
            .update({ status: "queued" })
            .eq("id", jobId)
            .select("status, attempt_count, error, started_at, finished_at");
          expect(error).toBeNull();
          expect(data).toEqual([
            {
              status: "queued",
              attempt_count: 0,
              error: null,
              started_at: null,
              finished_at: null,
            },
          ]);
          await admin.from("extraction_jobs").delete().eq("id", jobId);
        }
      });

      it("a job that has not failed cannot be re-queued", async () => {
        // privateJobId is `succeeded`: the UPDATE policy's USING clause never
        // matches it, so there is nothing to update.
        expectWriteDenied(
          await owner.client
            .from("extraction_jobs")
            .update({ status: "queued" })
            .eq("id", privateJobId)
            .select(),
        );
      });

      it("a retry may only change the status — not the document, type, or result", async () => {
        const jobId = await makeFailedJob();
        for (const forged of [
          { status: "queued" as const, result: RESULT },
          { status: "queued" as const, document_id: sharedDocId },
          { status: "queued" as const, job_type: "doc_summary" as const },
          { status: "queued" as const, model: "claude-opus-5" },
        ]) {
          expectWriteDenied(
            await owner.client
              .from("extraction_jobs")
              .update(forged)
              .eq("id", jobId)
              .select(),
          );
        }

        const { data } = await admin
          .from("extraction_jobs")
          .select("status, result, document_id")
          .eq("id", jobId);
        expect(data).toEqual([
          { status: "failed", result: null, document_id: privateDocId },
        ]);
        await admin.from("extraction_jobs").delete().eq("id", jobId);
      });

      it("tenant, family, contractor, and stranger cannot re-queue a failed job", async () => {
        const jobId = await makeFailedJob();
        for (const user of [tenant, family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("extraction_jobs")
              .update({ status: "queued" })
              .eq("id", jobId)
              .select(),
          );
        }

        const { data } = await admin
          .from("extraction_jobs")
          .select("status, attempt_count")
          .eq("id", jobId);
        expect(data).toEqual([{ status: "failed", attempt_count: 2 }]);
        await admin.from("extraction_jobs").delete().eq("id", jobId);
      });
    });

    // -----------------------------------------------------------------------
    // The worker's half of the state machine belongs to the worker
    // -----------------------------------------------------------------------

    describe("only the service role writes results", () => {
      it("nobody with an end-user identity can write a result or claim success", async () => {
        const jobId = await makeFailedJob();
        for (const user of [owner, manager, tenant, family, contractor, stranger]) {
          expectWriteDenied(
            await user.client
              .from("extraction_jobs")
              .update({ status: "succeeded", result: RESULT })
              .eq("id", jobId)
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("extraction_jobs")
              .update({ result: RESULT })
              .eq("id", jobId)
              .select(),
          );
          expectWriteDenied(
            await user.client
              .from("extraction_jobs")
              .update({ status: "processing" })
              .eq("id", jobId)
              .select(),
          );
        }

        const { data } = await admin
          .from("extraction_jobs")
          .select("status, result")
          .eq("id", jobId);
        expect(data).toEqual([{ status: "failed", result: null }]);
        await admin.from("extraction_jobs").delete().eq("id", jobId);
      });

      it("an owner cannot rewrite the result of a job that already succeeded", async () => {
        expectWriteDenied(
          await owner.client
            .from("extraction_jobs")
            .update({ result: { rent_amount_cents: { value: 1 } } })
            .eq("id", privateJobId)
            .select(),
        );

        const { data } = await admin
          .from("extraction_jobs")
          .select("result")
          .eq("id", privateJobId);
        expect(data).toEqual([{ result: RESULT }]);
      });

      it("the service role still owns the whole state machine (the worker works)", async () => {
        const jobId = await makeFailedJob();
        const { error: processingError } = await admin
          .from("extraction_jobs")
          .update({ status: "processing", started_at: new Date().toISOString() })
          .eq("id", jobId);
        expect(processingError).toBeNull();

        const { data, error } = await admin
          .from("extraction_jobs")
          .update({
            status: "succeeded",
            model: "mock",
            result: RESULT,
            error: null,
            finished_at: new Date().toISOString(),
          })
          .eq("id", jobId)
          .select("status, model");
        expect(error).toBeNull();
        expect(data).toEqual([{ status: "succeeded", model: "mock" }]);
        await admin.from("extraction_jobs").delete().eq("id", jobId);
      });
    });

    // -----------------------------------------------------------------------
    // Jobs are provenance: they go when their document goes, and not before
    // -----------------------------------------------------------------------

    describe("deletion", () => {
      it("nobody can delete a job — there is no delete policy", async () => {
        for (const user of [owner, manager, tenant, stranger]) {
          const { data, error } = await user.client
            .from("extraction_jobs")
            .delete()
            .eq("id", privateJobId)
            .select();
          if (error) {
            expect(error.code).toBe("42501");
          } else {
            expect(data ?? []).toEqual([]);
          }
        }

        const { data } = await admin
          .from("extraction_jobs")
          .select("id")
          .eq("id", privateJobId);
        expect(data).toHaveLength(1);
      });

      it("deleting the document takes its jobs with it", async () => {
        const { data: scratch } = await admin
          .from("documents")
          .insert({
            property_id: propertyId,
            uploaded_by: owner.id,
            title: "Scratch",
            category: "other" as const,
            storage_path: `${propertyId}/scratch.pdf`,
            mime_type: "application/pdf",
          })
          .select("id")
          .single();

        const { data: job } = await admin
          .from("extraction_jobs")
          .insert({
            document_id: scratch!.id,
            job_type: "doc_summary" as const,
          })
          .select("id")
          .single();

        await owner.client.from("documents").delete().eq("id", scratch!.id);

        const { data: gone } = await admin
          .from("extraction_jobs")
          .select("id")
          .eq("id", job!.id);
        expect(gone).toEqual([]);
      });
    });
  },
);
