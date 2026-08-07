/**
 * US1 onboarding smoke (T027): signup → create Home + Rental → invite →
 * invitee lands portal-only → stranger sees nothing.
 *
 * Requires a running Supabase stack (local: `supabase start` with email
 * confirmations disabled — the default — plus NEXT_PUBLIC_SUPABASE_* in the
 * environment). Without it the whole spec SKIPS — it never fakes green.
 *
 * Email delivery is not required: with RESEND_API_KEY absent the invite
 * dialog surfaces the single-use link as a copyable "dev invite link", which
 * is exactly what this flow uses.
 */
import { expect, test, type Page } from "@playwright/test";

const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

const run = Date.now();
const password = `Pw!${run}homeos`;
const ownerEmail = `e2e-owner-${run}@homeos-e2e.test`;
const inviteeEmail = `e2e-invitee-${run}@homeos-e2e.test`;
const strangerEmail = `e2e-stranger-${run}@homeos-e2e.test`;

async function signUp(page: Page, name: string, email: string): Promise<void> {
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

test.describe("US1 onboarding", () => {
  test.skip(!supabaseConfigured, "requires running Supabase");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);

  test("signup → properties → invite → portal-only invitee → stranger sees nothing", async ({
    browser,
  }) => {
    // ------------------------------------------------------------------ owner
    const ownerContext = await browser.newContext();
    const owner = await ownerContext.newPage();

    await owner.goto("/signup");
    await signUp(owner, "E2E Owner", ownerEmail);
    await owner.waitForURL("**/dashboard");
    await expect(
      owner.getByRole("heading", { name: "Welcome to HomeOS" }),
    ).toBeVisible();

    // Create a Home property (mode defaults to Home in the dialog).
    await owner
      .getByRole("button", { name: "Create your first property" })
      .click();
    await owner.getByLabel("Name").fill("Maple Craftsman");
    await owner.getByRole("button", { name: "Create property" }).click();
    await owner.waitForURL("**/properties/*");
    await expect(
      owner.getByRole("heading", { name: "Maple Craftsman" }),
    ).toBeVisible();

    // Create a Rental property via the list page dialog.
    await owner.goto("/properties?new=1");
    await owner.getByText("Rental", { exact: true }).click();
    await owner.getByLabel("Name").fill("Birchwood Duplex");
    await owner.getByRole("button", { name: "Create property" }).click();
    await owner.waitForURL("**/properties/*");
    const rentalUrl = new URL(owner.url());
    const rentalId = rentalUrl.pathname.split("/").pop()!;
    await expect(
      owner.getByRole("heading", { name: "Birchwood Duplex" }),
    ).toBeVisible();

    // Invite a portal member. Tenant invitations are deferred to US2 (units
    // don't exist yet — see TODO(T028)), so this exercises the family role.
    await owner.goto(`/properties/${rentalId}/settings`);
    await owner.getByRole("button", { name: "Invite" }).click();
    await owner.getByLabel("Email").fill(inviteeEmail);
    await owner.getByText("Family", { exact: true }).click();
    await owner.getByRole("button", { name: "Send invitation" }).click();

    // RESEND_API_KEY is absent in dev → the dialog shows the copyable link.
    const inviteLink = await owner
      .getByTestId("invite-link")
      .textContent({ timeout: 15_000 });
    expect(inviteLink).toBeTruthy();
    const invitePath = new URL(inviteLink!).pathname;

    // The pending invitation is listed with a revoke affordance.
    await owner.getByRole("button", { name: "Done" }).click();
    await expect(owner.getByText(inviteeEmail)).toBeVisible();
    await expect(owner.getByRole("button", { name: "Revoke" })).toBeVisible();

    // ---------------------------------------------------------------- invitee
    const inviteeContext = await browser.newContext();
    const invitee = await inviteeContext.newPage();

    await invitee.goto(invitePath);
    await expect(invitee.getByText("Join Birchwood Duplex")).toBeVisible();
    await invitee.getByRole("link", { name: "Create an account" }).click();
    await invitee.waitForURL("**/signup**");
    // Email is prefilled from the invitation.
    await expect(invitee.getByLabel("Email")).toHaveValue(inviteeEmail);
    await invitee.getByLabel("Name").fill("E2E Invitee");
    await invitee.getByLabel("Password").fill(password);
    await invitee.getByRole("button", { name: "Create account" }).click();

    // Signup returns to the invite page (next param), then accept.
    await invitee.waitForURL(`**${invitePath}`);
    await invitee.getByRole("button", { name: "Accept invitation" }).click();
    await invitee.waitForURL(`**/portal/${rentalId}`);
    await expect(
      invitee.getByText("Birchwood Duplex", { exact: true }),
    ).toBeVisible();
    await expect(invitee.getByText("Family", { exact: true })).toBeVisible();

    // Portal-only: the management shell always bounces them back (FR-006).
    await invitee.goto("/dashboard");
    await invitee.waitForURL(`**/portal/${rentalId}`);
    await invitee.goto(`/properties/${rentalId}`);
    await invitee.waitForURL(`**/portal/${rentalId}`);

    // The invitee never sees the owner's other property.
    await invitee.goto("/properties");
    await invitee.waitForURL(`**/portal/${rentalId}`);
    await expect(invitee.getByText("Maple Craftsman")).toHaveCount(0);

    // --------------------------------------------------------------- stranger
    const strangerContext = await browser.newContext();
    const stranger = await strangerContext.newPage();

    await stranger.goto("/signup");
    await signUp(stranger, "E2E Stranger", strangerEmail);
    await stranger.waitForURL("**/dashboard");

    // Guessing the portal URL reveals nothing — bounced to their own (empty)
    // dashboard, no property details leaked (spec US1 scenario 3).
    await stranger.goto(`/portal/${rentalId}`);
    await stranger.waitForURL("**/dashboard");
    await expect(stranger.getByText("Birchwood Duplex")).toHaveCount(0);

    // Guessing the management URL 404s without revealing the property.
    await stranger.goto(`/properties/${rentalId}`);
    await expect(stranger.getByText("Birchwood Duplex")).toHaveCount(0);

    await ownerContext.close();
    await inviteeContext.close();
    await strangerContext.close();
  });
});
