/**
 * US2 manual-manager journey (T040): unit → lease → expenses → report →
 * CSV download, then the tenant's view of the same property.
 *
 * The last act is the point of the whole story: the books are owner|manager
 * only in the database, not merely in the navigation, so the tenant is checked
 * twice — once against the management route (bounced to their portal) and once
 * against the export endpoint directly (403), which no amount of UI polish
 * could fake.
 *
 * Requires a running Supabase stack (local: `supabase start` with email
 * confirmations disabled — the default — plus NEXT_PUBLIC_SUPABASE_* in the
 * environment). Without it the whole spec SKIPS — it never fakes green.
 */
import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

const run = Date.now();
const password = `Pw!${run}homeos`;
const ownerEmail = `e2e-books-owner-${run}@homeos-e2e.test`;
const tenantEmail = `e2e-books-tenant-${run}@homeos-e2e.test`;

const today = new Date().toISOString().slice(0, 10);
const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;

async function signUp(page: Page, name: string, email: string): Promise<void> {
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

test.describe("US2 manual property manager", () => {
  test.skip(!supabaseConfigured, "requires running Supabase");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  test("unit → lease → expenses → report → CSV; tenant sees no books", async ({
    browser,
  }) => {
    // ------------------------------------------------------------------ owner
    const ownerContext = await browser.newContext();
    const owner = await ownerContext.newPage();

    await owner.goto("/signup");
    await signUp(owner, "E2E Books Owner", ownerEmail);
    await owner.waitForURL("**/dashboard");

    await owner.goto("/properties?new=1");
    await owner.getByText("Rental", { exact: true }).click();
    await owner.getByLabel("Name").fill("Cedar Row Duplex");
    await owner.getByRole("button", { name: "Create property" }).click();
    await owner.waitForURL("**/properties/*");
    const propertyId = new URL(owner.url()).pathname.split("/").pop()!;

    // ------------------------------------------------------------------- unit
    await owner.goto(`/properties/${propertyId}/units`);
    await owner.getByRole("button", { name: "New unit" }).first().click();
    await owner.getByLabel("Name").fill("Unit A");
    await owner.getByRole("button", { name: "Add unit" }).click();
    await expect(owner.getByText("Unit A")).toBeVisible();

    // ------------------------------------------------------------------ lease
    await owner.goto(`/properties/${propertyId}/leases`);
    await owner.getByRole("button", { name: "New lease" }).first().click();
    await owner.getByLabel("Unit").selectOption({ label: "Unit A" });
    await owner.getByLabel("Start date").fill(today);
    await owner.getByLabel("End date").fill(nextYear);
    await owner.getByLabel("Rent", { exact: true }).fill("1850.00");
    await owner.getByLabel("Occupant 1 name").fill("Alex Marlow");
    await owner.getByRole("button", { name: "Create lease" }).click();
    await expect(owner.getByText("Alex Marlow")).toBeVisible();

    // --------------------------------------------------------------- expenses
    await owner.goto(`/properties/${propertyId}/expenses`);

    // Money out.
    await owner.getByRole("button", { name: "Add transaction" }).first().click();
    await owner.getByLabel("Amount").fill("240.75");
    await owner.getByLabel("Date", { exact: true }).fill(today);
    await owner.getByLabel("Category").fill("Repairs");
    await owner.getByLabel("Paid to").fill("Rivera Plumbing");
    await owner.getByRole("button", { name: "Record expense" }).click();
    await expect(owner.getByText("Rivera Plumbing")).toBeVisible();

    // Money in.
    await owner.getByRole("button", { name: "Add transaction" }).first().click();
    await owner.getByRole("radio", { name: "Money in" }).check();
    await owner.getByLabel("Amount").fill("1850.00");
    await owner.getByLabel("Date", { exact: true }).fill(today);
    await owner.getByLabel("Category").fill("Rent");
    await owner.getByLabel("From", { exact: true }).fill("Alex Marlow");
    await owner.getByRole("button", { name: "Record income" }).click();

    // The ledger's own summary: 1850.00 in, 240.75 out, 1609.25 net.
    await expect(
      owner.getByText("$1,850.00 in · $240.75 out"),
    ).toBeVisible();
    await expect(owner.getByText("+$1,609.25").first()).toBeVisible();

    // ----------------------------------------------------------------- report
    await owner.getByRole("link", { name: "Reports" }).click();
    await owner.waitForURL("**/expenses/reports");
    await expect(
      owner.getByRole("heading", { name: "Money report" }),
    ).toBeVisible();
    // The report is built from the same aggregate as the ledger, so the
    // figures have to be identical. (`first()` because each figure also
    // appears in the chart labels and the category table below the tiles.)
    await expect(
      owner.getByText("$1,850.00", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      owner.getByText("$240.75", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      owner.getByText("+$1,609.25", { exact: true }).first(),
    ).toBeVisible();

    // ------------------------------------------------------------------- CSV
    const downloadPromise = owner.waitForEvent("download");
    await owner.getByRole("link", { name: "Download CSV" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain("homeos-expenses");

    const csvPath = await download.path();
    const csv = await readFile(csvPath, "utf8");
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(
      "Date,Kind,Category,Unit,Vendor,Description,Income,Expense,Net",
    );
    // Totals row matches the screen exactly — same helper, by construction.
    expect(lines[lines.length - 1]).toBe(
      "Totals,,,,,,1850.00,240.75,1609.25",
    );
    expect(csv).toContain("Rivera Plumbing");

    // ----------------------------------------------------------- invite tenant
    await owner.goto(`/properties/${propertyId}/settings`);
    await owner.getByRole("button", { name: "Invite" }).click();
    await owner.getByLabel("Email").fill(tenantEmail);
    await owner.getByText("Tenant", { exact: true }).click();
    await owner.getByLabel("Unit").selectOption({ label: "Unit A" });
    await owner.getByRole("button", { name: "Send invitation" }).click();

    const inviteLink = await owner
      .getByTestId("invite-link")
      .textContent({ timeout: 15_000 });
    expect(inviteLink).toBeTruthy();
    const invitePath = new URL(inviteLink!).pathname;

    // ----------------------------------------------------------------- tenant
    const tenantContext = await browser.newContext();
    const tenant = await tenantContext.newPage();

    await tenant.goto(invitePath);
    await tenant.getByRole("link", { name: "Create an account" }).click();
    await tenant.waitForURL("**/signup**");
    await tenant.getByLabel("Name").fill("E2E Tenant");
    await tenant.getByLabel("Password").fill(password);
    await tenant.getByRole("button", { name: "Create account" }).click();
    await tenant.waitForURL(`**${invitePath}`);
    await tenant.getByRole("button", { name: "Accept invitation" }).click();
    await tenant.waitForURL(`**/portal/${propertyId}`);

    // Their own lease is theirs to see…
    await tenant.goto(`/portal/${propertyId}/lease`);
    await expect(tenant.getByText("$1,850.00").first()).toBeVisible();

    // …but the books are not. The management route bounces them,
    await tenant.goto(`/properties/${propertyId}/expenses`);
    await tenant.waitForURL(`**/portal/${propertyId}`);
    await expect(tenant.getByText("Rivera Plumbing")).toHaveCount(0);

    await tenant.goto(`/properties/${propertyId}/expenses/reports`);
    await tenant.waitForURL(`**/portal/${propertyId}`);

    // …and the export endpoint refuses them outright, cookies and all.
    const denied = await tenant.request.get(
      `/api/export/expenses?propertyId=${propertyId}&period=all`,
    );
    expect(denied.status()).toBe(403);
    expect(await denied.text()).not.toContain("Rivera Plumbing");

    await ownerContext.close();
    await tenantContext.close();
  });
});
