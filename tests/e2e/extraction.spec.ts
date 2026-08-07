/**
 * US3 extraction journey (T050): upload the sample lease → the job runs →
 * the review screen shows what was found with the sentence behind it → edit
 * one value → Accept → the lease carries the accepted terms.
 *
 * The point of the story is the last two beats. The reader never writes a
 * lease; a person does, after reading the quotes (Constitution P3). So the
 * test deliberately changes a field before accepting and then checks the lease
 * shows the *edited* number, not the extracted one — that is the difference
 * between review and rubber-stamping.
 *
 * Requires a running Supabase stack with the Edge Function served and
 * `AI_MOCK=1` in its environment (local: `supabase start`, `supabase functions
 * serve process-extraction-job --env-file supabase/.env`), plus
 * NEXT_PUBLIC_SUPABASE_* for the app. Without it the whole spec SKIPS — it
 * never fakes green.
 */
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

/** Playwright runs from the repo root (playwright.config.ts testDir). */
const SAMPLE_LEASE = join(
  process.cwd(),
  "supabase/seed/fixtures/sample-lease.pdf",
);

const run = Date.now();
const password = `Pw!${run}homeos`;
const ownerEmail = `e2e-extraction-owner-${run}@homeos-e2e.test`;

const today = new Date().toISOString().slice(0, 10);
const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;

async function signUp(page: Page, name: string, email: string): Promise<void> {
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

test.describe("US3 read a lease and accept it", () => {
  test.skip(!supabaseConfigured, "requires running Supabase");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240_000);

  test("upload → job succeeds → cited review → edit → accept → lease updated", async ({
    page,
  }) => {
    // ------------------------------------------------------------------ owner
    await page.goto("/signup");
    await signUp(page, "E2E Extraction Owner", ownerEmail);
    await page.waitForURL("**/dashboard");

    await page.goto("/properties?new=1");
    await page.getByText("Rental", { exact: true }).click();
    await page.getByLabel("Name").fill("Birchwood Duplex");
    await page.getByRole("button", { name: "Create property" }).click();
    await page.waitForURL("**/properties/*");
    const propertyId = new URL(page.url()).pathname.split("/").pop()!;

    // ------------------------------------------------------------- unit+lease
    await page.goto(`/properties/${propertyId}/units`);
    await page.getByRole("button", { name: "New unit" }).first().click();
    await page.getByLabel("Name").fill("Unit A");
    await page.getByRole("button", { name: "Add unit" }).click();
    await expect(page.getByText("Unit A")).toBeVisible();

    // Deliberately wrong terms — the extraction is what corrects them.
    await page.goto(`/properties/${propertyId}/leases`);
    await page.getByRole("button", { name: "New lease" }).first().click();
    await page.getByLabel("Unit").selectOption({ label: "Unit A" });
    await page.getByLabel("Start date").fill(today);
    await page.getByLabel("End date").fill(nextYear);
    await page.getByLabel("Rent", { exact: true }).fill("1000.00");
    await page.getByLabel("Occupant 1 name").fill("Jordan Reyes");
    await page.getByRole("button", { name: "Create lease" }).click();
    await expect(page.getByText("Jordan Reyes")).toBeVisible();

    // Each lease row links to its detail page; there is exactly one here.
    await page.getByRole("link", { name: /Jordan Reyes/ }).first().click();
    await page.waitForURL("**/leases/*");
    const leaseId = new URL(page.url()).pathname.split("/").pop()!;

    // ----------------------------------------------------------- upload a PDF
    await page.goto(`/properties/${propertyId}/documents`);
    await page.getByRole("button", { name: "Upload" }).first().click();
    await page.setInputFiles("#document-file", SAMPLE_LEASE);
    await page.getByLabel("Title").fill("Birchwood lease 2026");
    await page.getByLabel("Category").selectOption({ label: "Lease" });
    await page.getByRole("button", { name: "Upload document" }).click();
    await expect(page.getByText("Birchwood lease 2026")).toBeVisible({
      timeout: 30_000,
    });

    // ------------------------------------------------------------- the review
    await page.goto(`/properties/${propertyId}/leases/${leaseId}/review`);
    await page.getByRole("link", { name: /Birchwood lease 2026/ }).click();
    await page.waitForURL(/\/review\?job=/);

    // Live status: the page was opened while the job may still have been
    // queued, and reaches "Read" without a reload.
    await expect(
      page.getByText("Read — check every field below"),
    ).toBeVisible({ timeout: 120_000 });

    // Cited: the value, and the sentence it came out of.
    await expect(page.getByText("Monthly rent of $1,850.00")).toBeVisible();
    await expect(page.getByText("sixty (60) days written notice")).toBeVisible();
    await expect(page.getByLabel("Rent", { exact: true })).toHaveValue("1850.00");
    await expect(page.getByLabel("Notice period (days)")).toHaveValue("60");

    // --------------------------------------------------- edit, then accept it
    // The extraction read $1,850.00; the real deposit was $2,000.00.
    await page.getByLabel("Security deposit").fill("2000.00");
    await page.getByRole("button", { name: "Accept these terms" }).click();

    await page.waitForURL(`**/properties/${propertyId}/leases/${leaseId}`);
    await expect(page.getByText("$1,850.00/mo")).toBeVisible();
    // The edit won, not the extraction.
    await expect(page.getByText("$2,000.00")).toBeVisible();
    await expect(page.getByText("60 days")).toBeVisible();
    await expect(
      page.getByText("accepted from a document you reviewed"),
    ).toBeVisible();
  });
});
