/**
 * US5 calendar journey (T066): dates that exist somewhere in HomeOS turn up on
 * the calendar under the right kind, and the daily cron turns one of them into
 * a real task and a real notification.
 *
 * The two halves are the two halves of the milestone. The first is a *read*
 * proof: `public.calendar_events` is a view over five relations, so a lease, a
 * warranty and an upkeep schedule created through three different dialogs have
 * to reappear in one place, each labelled with its own kind — and a kind filter
 * has to be able to hide the others. The second is a *write* proof: hitting
 * `/api/cron/daily` with the cron secret must materialize the schedule into a
 * task and announce it in the notification centre, and doing it twice must
 * change nothing (idempotency is a partial unique index, not a hope).
 *
 * Requires a running Supabase stack (local: `supabase start`, then
 * `npm run e2e`). Without NEXT_PUBLIC_SUPABASE_URL the whole spec SKIPS, and
 * the cron half additionally needs CRON_SECRET and the service-role key —
 * without them it skips loudly rather than asserting nothing.
 */
import { expect, test, type Page } from "@playwright/test";

const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
const cronSecret = process.env.CRON_SECRET ?? "";
const adminConfigured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

const run = Date.now();
const password = `Pw!${run}homeos`;
const ownerEmail = `e2e-cal-owner-${run}@homeos-e2e.test`;

const APPLIANCE = "Water heater";
const UPKEEP_JOB = `Flush the water heater ${run}`;

// ---------------------------------------------------------------------------
// Dates. All UTC, all derived from one "now", so a run at 23:58 cannot put half
// the fixture in one month and half in the next.
// ---------------------------------------------------------------------------

const now = new Date();
const today = now.toISOString().slice(0, 10);
const thisMonth = today.slice(0, 7);

/** `YYYY-MM` of the month after this one. */
const nextMonth = (() => {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1; // 0-based → 1-based, then +1 month
  return month > 11
    ? `${year + 1}-01`
    : `${year}-${String(month + 1).padStart(2, "0")}`;
})();

function daysIn(month: string): number {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  return new Date(Date.UTC(year, index, 0)).getUTCDate();
}

/** Everything datable is pushed into next month so one navigation finds it. */
const leaseEnd = `${nextMonth}-${String(daysIn(nextMonth)).padStart(2, "0")}`;
const warrantyExpires = `${nextMonth}-15`;

async function signUp(page: Page, name: string, email: string): Promise<void> {
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

test.describe("US5 calendar, tasks and notifications", () => {
  test.skip(!supabaseConfigured, "requires running Supabase");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240_000);

  let propertyId = "";
  let owner: Page;

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    owner = await context.newPage();

    await owner.goto("/signup");
    await signUp(owner, "E2E Calendar Owner", ownerEmail);
    await owner.waitForURL("**/dashboard");

    await owner.goto("/properties?new=1");
    await owner.getByText("Rental", { exact: true }).click();
    await owner.getByLabel("Name").fill("Calendar Row");
    await owner.getByRole("button", { name: "Create property" }).click();
    await owner.waitForURL("**/properties/*");
    propertyId = new URL(owner.url()).pathname.split("/").pop()!;

    // A tenancy needs a unit to hang off.
    await owner.goto(`/properties/${propertyId}/units`);
    await owner.getByRole("button", { name: "New unit" }).first().click();
    await owner.getByLabel("Name").fill("Unit A");
    await owner.getByRole("button", { name: "Add unit" }).click();
    await expect(owner.getByText("Unit A")).toBeVisible();

    // An ACTIVE lease: the calendar view deliberately ignores drafts, because a
    // term that is not in force has no rent to collect.
    await owner.goto(`/properties/${propertyId}/leases`);
    await owner.getByRole("button", { name: "New lease" }).first().click();
    await owner.getByLabel("Unit").selectOption({ label: "Unit A" });
    await owner
      .getByLabel("Status")
      .selectOption({ label: "Active — this lease is in force" });
    await owner.getByLabel("Start date").fill(today);
    await owner.getByLabel("End date").fill(leaseEnd);
    await owner.getByLabel("Rent", { exact: true }).fill("1850.00");
    await owner.getByLabel("Occupant 1 name").fill("Alex Marlow");
    await owner.getByRole("button", { name: "Create lease" }).click();
    await expect(owner.getByText("Alex Marlow")).toBeVisible();

    // An appliance, its cover, and a recurring job that is due this morning.
    await owner.goto(`/properties/${propertyId}/appliances`);
    await owner.getByRole("button", { name: "New appliance" }).first().click();
    await owner.getByLabel("Name").fill(APPLIANCE);
    await owner.getByRole("button", { name: "Add appliance" }).click();
    await expect(
      owner.getByRole("link", { name: APPLIANCE }),
    ).toBeVisible();

    await owner.getByRole("link", { name: APPLIANCE }).click();
    await owner.waitForURL(/\/appliances\/[0-9a-f-]{36}$/);

    await owner.getByRole("button", { name: "Add warranty" }).first().click();
    await owner.getByLabel("Provider").fill("Acme Cover");
    await owner.getByLabel("Expires").fill(warrantyExpires);
    await owner
      .getByRole("button", { name: "Add warranty", exact: true })
      .last()
      .click();
    await expect(owner.getByText("Acme Cover")).toBeVisible();

    await owner.getByRole("button", { name: "Add upkeep job" }).first().click();
    await owner.getByLabel("Job").fill(UPKEEP_JOB);
    await owner.getByLabel("Repeats").selectOption({ label: "Monthly" });
    await owner.getByLabel("Next due").fill(today);
    await owner.getByRole("button", { name: "Add job" }).click();
    await expect(owner.getByText(UPKEEP_JOB)).toBeVisible();
  });

  test.afterAll(async () => {
    await owner?.context().close();
  });

  test("seeded lease, warranty and schedule dates land on the calendar under their own kinds", async () => {
    // ------------------------------------------------- this month: the upkeep
    await owner.goto("/calendar?view=agenda");
    await expect(
      owner.getByRole("heading", { name: "Calendar" }),
    ).toBeVisible();
    await expect(owner.getByText(UPKEEP_JOB)).toBeVisible();

    // The chip counts come from the view, so a non-zero "Upkeep" chip is the
    // honest statement that the schedule branch of the union fired.
    await expect(
      owner.getByRole("link", { name: /^Upkeep [1-9]/ }),
    ).toBeVisible();

    // ------------------------------------- next month: rent, lease end, cover
    await owner.goto(`/calendar?month=${nextMonth}&view=agenda`);
    await expect(owner.getByText(/^Rent due/).first()).toBeVisible();
    await expect(owner.getByText(/^Lease ends/).first()).toBeVisible();
    await expect(
      owner.getByText(`Warranty expires (${APPLIANCE})`),
    ).toBeVisible();

    // --------------------------------------------------------- the kind filter
    await owner.goto(`/calendar?month=${nextMonth}&kind=warranty&view=agenda`);
    await expect(
      owner.getByText(`Warranty expires (${APPLIANCE})`),
    ).toBeVisible();
    await expect(owner.getByText(/^Rent due/)).toHaveCount(0);
    await expect(owner.getByText(/^Lease ends/)).toHaveCount(0);

    // ------------------------------------------------------ the month it is in
    // A month with nothing in it says so rather than rendering an empty grid.
    await owner.goto(`/calendar?month=${thisMonth}&kind=lease_end&view=agenda`);
    await expect(
      owner.getByText("Nothing dated this month").first(),
    ).toBeVisible();
  });

  test("the daily cron materializes the schedule into a task and announces it", async () => {
    test.skip(
      !cronSecret || !adminConfigured,
      "requires CRON_SECRET and SUPABASE_SERVICE_ROLE_KEY",
    );

    const invoke = () =>
      owner.request.get("/api/cron/daily", {
        headers: { Authorization: `Bearer ${cronSecret}` },
      });

    const first = await invoke();
    expect(first.status()).toBe(200);
    const body = await first.json();
    expect(body.materializedTasks).toBeGreaterThanOrEqual(1);

    // ------------------------------------------------------------------ tasks
    await owner.goto("/tasks");
    await expect(owner.getByText(UPKEEP_JOB)).toBeVisible();
    // A materialized task says where it came from — it is not the same object
    // as one somebody typed.
    await expect(owner.getByText("Upkeep").first()).toBeVisible();
    await expect(owner.getByRole("heading", { name: "Today" })).toBeVisible();

    // --------------------------------------------------------- notifications
    await owner.goto("/notifications");
    await expect(
      owner.getByRole("heading", { name: "Notifications" }),
    ).toBeVisible();
    await expect(owner.getByText(`Due today: ${UPKEEP_JOB}`)).toBeVisible();
    // The warranty is inside the 60-day notice window, so it was announced too.
    await expect(
      owner.getByText(new RegExp(`^${APPLIANCE}: warranty expires`)),
    ).toBeVisible();

    // Reading one clears it, and only it.
    await owner
      .getByRole("button", { name: "Mark read" })
      .first()
      .click();
    await expect(owner.getByRole("button", { name: "Mark all read" })).toBeVisible();

    // ------------------------------------------------------------ run it again
    // Exactly-once is a partial unique index; this is the statement of it.
    const second = await invoke();
    expect(second.status()).toBe(200);

    await owner.goto("/tasks");
    await expect(owner.getByText(UPKEEP_JOB)).toHaveCount(1);

    await owner.goto("/notifications");
    await expect(
      owner.getByText(`Due today: ${UPKEEP_JOB}`),
    ).toHaveCount(1);
  });
});
