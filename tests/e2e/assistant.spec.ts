/**
 * US6 assistant journey (T073): the assistant answers from real data, and it
 * cannot write anything without being told to.
 *
 * Three beats, and the middle one is the point of the milestone.
 *
 *   1. **A read question gets a grounded answer.** The model calls a tool, the
 *      tool runs through the caller's own RLS client, and the answer names the
 *      property this account actually owns — not a plausible one.
 *   2. **Deny writes nothing.** The proposal renders as a card showing exactly
 *      what would be written; declining it leaves the tasks list untouched.
 *      This is asserted against the database's view of the world (the /tasks
 *      page), not against the chat transcript, because a chat that merely says
 *      "cancelled" while a row exists is the failure worth catching.
 *   3. **Approve creates the record.** The same proposal, approved, produces
 *      exactly one task.
 *
 * The whole spec runs on `AI_MOCK=1` (playwright.config.ts sets it for the dev
 * server), so no key is needed and the script is deterministic — but everything
 * below the token generator is the real thing: the real agent, the real
 * approval round trip, the real tools, the real RLS.
 *
 * Requires a running Supabase stack (local: `supabase start`, then
 * `npm run e2e`). Without NEXT_PUBLIC_SUPABASE_URL the whole spec SKIPS — it
 * never fakes green.
 */
import { expect, test, type Page } from "@playwright/test";

const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

const run = Date.now();
const password = `Pw!${run}homeos`;
const ownerEmail = `e2e-assistant-owner-${run}@homeos-e2e.test`;

const PROPERTY = `Assistant Cottage ${run}`;
/** The words the mock script turns into a task title, verbatim. */
const TASK = `bleed the radiators ${run}`;

async function signUp(page: Page, name: string, email: string): Promise<void> {
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
}

/** Ask the assistant something and wait for the turn to settle. */
async function ask(page: Page, question: string): Promise<void> {
  await page.getByLabel("Ask the assistant").fill(question);
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("button", { name: "Working…" })).toHaveCount(0, {
    timeout: 30_000,
  });
}

test.describe("US6 assistant", () => {
  test.skip(!supabaseConfigured, "requires running Supabase");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240_000);

  let owner: Page;

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    owner = await context.newPage();

    await owner.goto("/signup");
    await signUp(owner, "E2E Assistant Owner", ownerEmail);
    await owner.waitForURL("**/dashboard");

    await owner.goto("/properties?new=1");
    await owner.getByLabel("Name").fill(PROPERTY);
    await owner.getByRole("button", { name: "Create property" }).click();
    await owner.waitForURL("**/properties/*");
  });

  test.afterAll(async () => {
    await owner?.context().close();
  });

  test("a read question is answered from a tool result", async () => {
    await owner.goto("/assistant");
    await expect(owner.getByRole("heading", { name: "Assistant" })).toBeVisible();

    await ask(owner, "What properties do I have?");

    // The trace says a tool ran…
    await expect(owner.getByText("Checked your properties")).toBeVisible();
    // …and the answer names the property this account actually owns. A model
    // answering from the conversation alone could not have produced it.
    await expect(owner.getByText(PROPERTY, { exact: false })).toBeVisible();

    // The conversation was saved and survives a reload.
    await owner.reload();
    await expect(owner.getByText("Checked your properties")).toBeVisible();
  });

  test("a denied proposal writes nothing", async () => {
    await owner.goto("/assistant");
    await ask(owner, `Remind me to ${TASK}`);

    // The card shows exactly what would be written, before anything is.
    await expect(owner.getByText("Add a task")).toBeVisible();
    await expect(
      owner.getByText("Nothing is written until you approve this."),
    ).toBeVisible();
    await expect(owner.getByText(TASK, { exact: false })).toBeVisible();

    await owner.getByRole("button", { name: "Deny" }).click();
    await expect(
      owner.getByText("Declined — nothing was written."),
    ).toBeVisible({ timeout: 30_000 });

    // The claim that matters is about the database, not the transcript.
    await owner.goto("/tasks");
    await expect(owner.getByText(TASK, { exact: false })).toHaveCount(0);
  });

  test("an approved proposal creates the task", async () => {
    await owner.goto("/assistant");
    await ask(owner, `Remind me to ${TASK}`);

    await expect(owner.getByText("Add a task")).toBeVisible();
    await owner.getByRole("button", { name: "Approve" }).click();
    await expect(owner.getByText("Task added.").first()).toBeVisible({
      timeout: 30_000,
    });

    await owner.goto("/tasks");
    await expect(owner.getByText(TASK, { exact: false })).toHaveCount(1);
  });
});
