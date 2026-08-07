/**
 * US7 demo mode (T077): one click into a populated world, every primary
 * destination alive, the tenant persona in their own portal, and a reset that
 * can run twice without leaving a duplicate behind.
 *
 * Requires a running Supabase stack AND a seeded demo world
 * (`npm run seed:demo`). Without NEXT_PUBLIC_SUPABASE_URL the whole spec
 * SKIPS — it never fakes green — and if the stack is up but nobody has seeded,
 * the first test says so in as many words rather than failing on a selector
 * twelve steps later.
 *
 * The reset half additionally needs CRON_SECRET, because POST /api/demo/reset
 * is guarded exactly like the nightly cron.
 */
import { expect, test, type Page } from "@playwright/test";

const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
const cronSecret = process.env.CRON_SECRET ?? "";

/** Console errors are a failure condition here, so they are collected per page. */
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // Next's dev overlay and React's hydration-timing chatter are not the
    // product's errors; anything else is.
    if (/Download the React DevTools/i.test(text)) return;
    if (/\[Fast Refresh\]/i.test(text)) return;
    problems.push(text);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  return problems;
}

/** Click the demo card's primary button and wait for wherever it lands. */
async function enterDemo(page: Page, persona: "owner" | "tenant"): Promise<void> {
  await page.goto("/login");
  const button =
    persona === "owner"
      ? page.getByRole("button", { name: "Open the demo" })
      : page.getByRole("button", { name: /tenant's side/i });
  await expect(button).toBeVisible();
  await button.click();
  await page.waitForLoadState("networkidle");
}

/** The "nobody seeded this" path, surfaced by POST /api/demo/login. */
async function assertSeeded(page: Page): Promise<void> {
  const unseeded = page.getByText("has not been seeded", { exact: false });
  if (await unseeded.isVisible().catch(() => false)) {
    throw new Error(
      "The demo world is not seeded on this stack. Run `npm run seed:demo` before `npm run e2e`.",
    );
  }
}

test.describe("US7 demo mode", () => {
  test.skip(!supabaseConfigured, "requires running Supabase");
  test.setTimeout(120_000);

  test("the login page offers the demo, with credentials in the open", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(
      page.getByRole("heading", { name: "Try the live demo" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open the demo" }),
    ).toBeVisible();
    // Both personas, and the credentials for anyone who would rather type them.
    await expect(page.getByText("demo.owner@homeos.demo")).toBeVisible();
    await expect(page.getByText("demo.tenant@homeos.demo")).toBeVisible();
  });

  test("one click lands the owner in a populated dashboard", async ({ page }) => {
    const problems = watchConsole(page);

    await enterDemo(page, "owner");
    await assertSeeded(page);

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole("heading", { name: "Your properties" }),
    ).toBeVisible();

    // Populated, not merely rendered: the empty state is a different heading.
    await expect(
      page.getByRole("heading", { name: "Welcome to HomeOS" }),
    ).toHaveCount(0);
    await expect(page.getByText("Maple Craftsman")).toBeVisible();
    await expect(page.getByText("Birchwood Duplex")).toBeVisible();

    // The banner is the promise the nightly cron keeps.
    await expect(page.getByText("Demo data — resets nightly")).toBeVisible();

    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("every primary destination renders with data and no console error", async ({
    page,
  }) => {
    const problems = watchConsole(page);
    await enterDemo(page, "owner");
    await assertSeeded(page);

    // path -> a phrase that only appears when the screen has something in it.
    const destinations: Array<[string, RegExp]> = [
      ["/properties", /Birchwood Duplex/],
      ["/tasks", /Test the smoke alarms/],
      ["/messages", /Kitchen sink drips/],
      ["/calendar", /Rent due/],
      ["/notifications", /Lease ends in 60 days/],
      ["/assistant", /coming up across both properties/i],
      ["/settings", /Rafferty Plumbing/],
    ];

    for (const [path, evidence] of destinations) {
      await page.goto(path);
      await expect(page.getByText(evidence).first(), `${path} is empty`).toBeVisible();
    }

    // And the per-property tabs, on the rental, where most of the world lives.
    await page.goto("/properties");
    await page.getByText("Birchwood Duplex").first().click();
    await page.waitForURL(/\/properties\/[0-9a-f-]{36}$/);
    const propertyUrl = page.url();

    const tabs: Array<[string, RegExp]> = [
      ["units", /Unit A/],
      ["leases", /Unit B/],
      ["appliances", /Refrigerator/],
      ["documents", /signed lease/i],
      ["expenses", /Rent received/],
      ["expenses/reports", /Money in/i],
      ["maintenance", /No hot water in Unit A/],
      ["settings", /casey\.nunes@example\.com/],
    ];
    for (const [tab, evidence] of tabs) {
      await page.goto(`${propertyUrl}/${tab}`);
      await expect(page.getByText(evidence).first(), `${tab} is empty`).toBeVisible();
    }

    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("the pre-run lease extraction is waiting on the review screen", async ({
    page,
  }) => {
    await enterDemo(page, "owner");
    await assertSeeded(page);

    await page.goto("/properties");
    await page.getByText("Birchwood Duplex").first().click();
    await page.waitForURL(/\/properties\/[0-9a-f-]{36}$/);
    await page.goto(`${page.url()}/leases`);

    await page.getByRole("link", { name: /Unit A/ }).first().click();
    await page.waitForURL(/\/leases\/[0-9a-f-]{36}$/);
    await page.goto(`${page.url()}/review`);

    // The fixture's own figures, read back out of the seeded job result.
    await expect(page.getByText("1,850").first()).toBeVisible();
  });

  test("the tenant persona lands in their portal", async ({ page }) => {
    const problems = watchConsole(page);

    await enterDemo(page, "tenant");
    await assertSeeded(page);

    await expect(page).toHaveURL(/\/portal\/[0-9a-f-]{36}$/);
    await expect(page.getByText("Birchwood Duplex")).toBeVisible();
    await expect(page.getByText("Demo data — resets nightly")).toBeVisible();

    const portalUrl = page.url();
    for (const [path, evidence] of [
      ["lease", /1,850/],
      ["maintenance", /Kitchen sink drips/],
      ["messages", /Building notices/],
    ] as Array<[string, RegExp]>) {
      await page.goto(`${portalUrl}/${path}`);
      await expect(page.getByText(evidence).first(), `${path} is empty`).toBeVisible();
    }

    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("a demo account cannot change its own credentials", async ({ page }) => {
    await enterDemo(page, "owner");
    await assertSeeded(page);

    await page.goto("/settings");
    // Explained, not silently ignored (spec.md §US7 acceptance 3).
    await expect(page.getByText("shared demo account")).toBeVisible();
    await expect(page.getByLabel("Display name")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  test("resetting twice leaves no duplicates", async ({ page, request }) => {
    test.skip(!cronSecret, "requires CRON_SECRET");

    const headers = { authorization: `Bearer ${cronSecret}` };

    const first = await request.post("/api/demo/reset", { headers });
    expect(first.ok(), await first.text()).toBe(true);
    const firstBody = await first.json();

    const second = await request.post("/api/demo/reset", { headers });
    expect(second.ok(), await second.text()).toBe(true);
    const secondBody = await second.json();

    // The world is rebuilt from the same description each time, so a second
    // run must write the same number of rows — more would mean the purge
    // missed something and the two worlds are now stacked on top of each other.
    expect(secondBody.seeded.totalRows).toBe(firstBody.seeded.totalRows);
    expect(secondBody.purged.properties).toBe(2);
    expect(secondBody.warnings).toEqual([]);

    // And the app agrees: still exactly two properties, not four.
    await enterDemo(page, "owner");
    await assertSeeded(page);
    await expect(page.getByText("Maple Craftsman")).toHaveCount(1);
    await expect(page.getByText("Birchwood Duplex")).toHaveCount(1);
  });
});
