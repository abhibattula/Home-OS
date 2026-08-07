/**
 * US4 maintenance journey (T057): a tenant reports a leak with a photo → the
 * triage card appears → the owner assigns a contractor and moves the work
 * along → the two of them talk, live, in both directions → the unread badge
 * counts and then clears → and the tenant cannot change the status, however
 * they ask.
 *
 * Two browser contexts, on purpose. The whole point of this milestone is that
 * two people are looking at the same fault from different sides, so a single
 * context could not tell whether a message really crossed the wire or the page
 * merely re-rendered its own optimistic copy.
 *
 * The last beat is the one that is not about UI at all. FR-014 says a tenant
 * may report and discuss but never mark their own leak fixed, and that promise
 * lives in `guard_request_workflow_columns` (0007_maintenance_chat.sql), not in
 * a hidden button — so the test bypasses the UI entirely and PATCHes PostgREST
 * with the tenant's own session, the way an attacker would.
 *
 * Requires a running Supabase stack with `AI_MOCK=1` for the app (local:
 * `supabase start`, then `npm run e2e`). Without NEXT_PUBLIC_SUPABASE_URL the
 * whole spec SKIPS — it never fakes green.
 */
import {
  expect,
  test,
  type BrowserContext,
  type Page,
} from "@playwright/test";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const supabaseConfigured = Boolean(supabaseUrl);

const run = Date.now();
const password = `Pw!${run}homeos`;
const ownerEmail = `e2e-maint-owner-${run}@homeos-e2e.test`;
const tenantEmail = `e2e-maint-tenant-${run}@homeos-e2e.test`;

/** A real (if tiny) PNG, so the browser-side compressor has something to decode. */
const PHOTO = {
  name: "leak.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
};

async function signUp(page: Page, name: string, email: string): Promise<void> {
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

/**
 * The signed-in user's access token, straight out of the auth cookie
 * @supabase/ssr writes. Chunked (`.0`, `.1`) once it outgrows one cookie, and
 * base64-prefixed since supabase-js v2.
 */
async function accessToken(context: BrowserContext): Promise<string> {
  const cookies = await context.cookies();
  const chunks = cookies
    .filter((cookie) => /^sb-.+-auth-token(\.\d+)?$/.test(cookie.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (chunks.length === 0) {
    throw new Error("No Supabase auth cookie — is the session really signed in?");
  }

  let raw = decodeURIComponent(chunks.map((chunk) => chunk.value).join(""));
  if (raw.startsWith("base64-")) {
    raw = Buffer.from(raw.slice("base64-".length), "base64").toString("utf8");
  }

  const session = JSON.parse(raw) as
    | { access_token?: string }
    | [string, ...unknown[]];
  const token = Array.isArray(session) ? session[0] : session.access_token;
  if (!token) throw new Error("Auth cookie carried no access token.");
  return token;
}

/** Reload until the server has caught up — used for the deferred triage. */
async function reloadUntil(page: Page, assert: () => Promise<void>) {
  await expect(async () => {
    await page.reload();
    await assert();
  }).toPass({ timeout: 60_000 });
}

test.describe("US4 report, triage, assign, and talk about it", () => {
  test.skip(!supabaseConfigured, "requires running Supabase");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(300_000);

  test("tenant reports with a photo → triage → assign + advance → live chat both ways → unread → tenant cannot change status", async ({
    browser,
  }) => {
    // ------------------------------------------------------------------ owner
    const ownerContext = await browser.newContext();
    const owner = await ownerContext.newPage();

    await owner.goto("/signup");
    await signUp(owner, "E2E Maintenance Owner", ownerEmail);
    await owner.waitForURL("**/dashboard");

    await owner.goto("/properties?new=1");
    await owner.getByText("Rental", { exact: true }).click();
    await owner.getByLabel("Name").fill("Cedar Row");
    await owner.getByRole("button", { name: "Create property" }).click();
    await owner.waitForURL("**/properties/*");
    const propertyId = new URL(owner.url()).pathname.split("/").pop()!;

    // A tenant is always pinned to a unit, so one has to exist first.
    await owner.goto(`/properties/${propertyId}/units`);
    await owner.getByRole("button", { name: "New unit" }).first().click();
    await owner.getByLabel("Name").fill("Unit 1");
    await owner.getByRole("button", { name: "Add unit" }).click();
    await expect(owner.getByText("Unit 1")).toBeVisible();

    // The contractor directory is personal to the owner (0004): add the one
    // this job will be handed to.
    await owner.goto("/settings");
    await owner.getByRole("button", { name: "Add contractor" }).first().click();
    await owner.getByLabel("Name").fill("Ray Nolan");
    await owner.getByLabel("Trade").fill("Plumber");
    await owner
      .getByRole("button", { name: "Add contractor", exact: true })
      .last()
      .click();
    await expect(owner.getByText("Ray Nolan")).toBeVisible();

    // Invite the tenant.
    await owner.goto(`/properties/${propertyId}/settings`);
    await owner.getByRole("button", { name: "Invite" }).click();
    await owner.getByLabel("Email").fill(tenantEmail);
    await owner.getByText("Tenant", { exact: true }).click();
    await owner.getByRole("button", { name: "Send invitation" }).click();
    const inviteLink = await owner
      .getByTestId("invite-link")
      .textContent({ timeout: 15_000 });
    expect(inviteLink).toBeTruthy();
    const invitePath = new URL(inviteLink!).pathname;
    await owner.getByRole("button", { name: "Done" }).click();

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

    // ------------------------------------------------- report it, with a photo
    await tenant.goto(`/portal/${propertyId}/maintenance/new`);
    await tenant.getByLabel("Title").fill("Kitchen tap leaking");
    await tenant
      .getByLabel("What is happening")
      .fill(
        "The cold tap has been dripping since Tuesday and there is a leak under the sink.",
      );
    await tenant.setInputFiles("#request-photos", PHOTO);
    await tenant.getByRole("button", { name: "Submit request" }).click();
    await expect(tenant.getByText("Reported")).toBeVisible({ timeout: 60_000 });

    await tenant.getByRole("link", { name: "Back to requests" }).click();
    await tenant.waitForURL(`**/portal/${propertyId}/maintenance`);
    await tenant.getByRole("link", { name: /Kitchen tap leaking/ }).click();
    await tenant.waitForURL(/\/portal\/.*\/maintenance\/[0-9a-f-]{36}$/);
    const requestId = new URL(tenant.url()).pathname.split("/").pop()!;

    // The triage is dispatched after the response, so it lands a beat later.
    // AI_MOCK=1 routes "leak" to plumbing / high urgency (lib/ai/mock.ts).
    await reloadUntil(tenant, async () => {
      await expect(
        tenant.getByText("First read from HomeOS"),
      ).toBeVisible({ timeout: 5000 });
      await expect(tenant.getByText("High urgency")).toBeVisible({
        timeout: 5000,
      });
    });
    await expect(
      tenant.getByText("Failed fixture seal or supply-line leak"),
    ).toBeVisible();
    // The photo made it into the private bucket and comes back signed.
    await expect(
      tenant.getByRole("link", { name: /Open photo 1 of 1/ }),
    ).toBeVisible();
    // A tenant is told what is happening; they are not given the controls.
    await expect(
      tenant.getByRole("button", { name: "Mark complete" }),
    ).toHaveCount(0);
    await expect(
      tenant.getByRole("combobox", { name: "Assign to" }),
    ).toHaveCount(0);

    // -------------------------------------------------- owner assigns + starts
    await owner.goto(`/properties/${propertyId}/maintenance`);
    await expect(owner.getByText("Kitchen tap leaking")).toBeVisible();
    await owner.goto(`/properties/${propertyId}/maintenance/${requestId}`);

    await owner
      .getByLabel("Assign to")
      .selectOption({ label: "Ray Nolan — Plumber" });
    await owner.getByRole("button", { name: "Save assignment" }).click();
    await expect(owner.getByText("with Ray Nolan")).toBeVisible({
      timeout: 30_000,
    });

    // "Mark complete" is only offered from `in_progress`, so its arrival is
    // the honest proof the status moved — the stepper rail always names every
    // step whatever state the request is in.
    await owner.getByRole("button", { name: "Start work" }).click();
    await expect(
      owner.getByRole("button", { name: "Mark complete" }),
    ).toBeVisible({ timeout: 30_000 });

    // ------------------------------------------------------- live, both ways
    // The tenant is sitting on the request; the owner types into the same
    // thread from the other context.
    await tenant.goto(`/portal/${propertyId}/maintenance/${requestId}`);
    await expect(tenant.getByRole("log", { name: "Conversation" })).toBeVisible();

    const fromOwner = `Ray can come Thursday morning — ${run}`;
    await owner.getByLabel("Message").fill(fromOwner);
    await owner.getByRole("button", { name: "Send" }).click();
    await expect(owner.getByText(fromOwner)).toBeVisible();
    // No reload: this crossed the wire.
    await expect(tenant.getByText(fromOwner)).toBeVisible({ timeout: 30_000 });

    const fromTenant = `Thursday works, I will be in — ${run}`;
    await tenant.getByLabel("Message").fill(fromTenant);
    await tenant.getByRole("button", { name: "Send" }).click();
    await expect(owner.getByText(fromTenant)).toBeVisible({ timeout: 30_000 });

    // ------------------------------------------------------------ unread badge
    // The tenant leaves the thread; what arrives next is unread.
    await tenant.goto(`/portal/${propertyId}`);
    const bell = tenant.getByTestId("unread-bell");
    // Everything said so far was read with the thread open.
    await expect(bell).toHaveAttribute("aria-label", "Messages", {
      timeout: 30_000,
    });

    const whileAway = `One more thing about the cupboard — ${run}`;
    await owner.getByLabel("Message").fill(whileAway);
    await owner.getByRole("button", { name: "Send" }).click();

    // No reload here either: the bell subscribes and re-reads the count.
    await expect(bell).toHaveAttribute("aria-label", /1 unread message/, {
      timeout: 30_000,
    });

    // Reading it clears the badge — one `last_read_at`, no second counter.
    await tenant.goto(`/portal/${propertyId}/maintenance/${requestId}`);
    await expect(tenant.getByText(whileAway)).toBeVisible({ timeout: 30_000 });
    await tenant.goto(`/portal/${propertyId}`);
    await expect(tenant.getByTestId("unread-bell")).toHaveAttribute(
      "aria-label",
      "Messages",
      { timeout: 30_000 },
    );

    // ------------------------------------- the tenant cannot change the status
    expect(
      anonKey,
      "NEXT_PUBLIC_SUPABASE_ANON_KEY is required to test the RLS refusal",
    ).toBeTruthy();

    const token = await accessToken(tenantContext);
    const refused = await tenantContext.request.fetch(
      `${supabaseUrl}/rest/v1/maintenance_requests?id=eq.${requestId}`,
      {
        method: "PATCH",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        data: { status: "completed" },
      },
    );

    // Either the guard trigger raises 42501, or the UPDATE policy matches no
    // row and PostgREST answers 200 with an empty array. Both are refusals;
    // what must never happen is a request coming back marked completed.
    if (refused.ok()) {
      expect(await refused.json()).toEqual([]);
    } else {
      expect(refused.status()).toBe(403);
    }

    // Still in progress: nothing the tenant sent moved it.
    await owner.reload();
    await expect(
      owner.getByRole("button", { name: "Mark complete" }),
    ).toBeVisible();

    await ownerContext.close();
    await tenantContext.close();
  });
});
