import { expect, test } from "@playwright/test";

/**
 * Landing page (T080).
 *
 * Deliberately does NOT skip without Supabase. The landing page is the one
 * surface that has to render on a cold clone with no database at all, so the
 * whole point of this file is to prove that it does. The only thing that needs
 * the stack is where the demo button *lands* — so we assert that the button
 * posts to the right route, and let it come to rest either inside the app (a
 * seeded deployment) or back on the sign-in page carrying an explanation (an
 * unconfigured one).
 */

const HEADLINE = "One app for your home and rentals.";

test("renders the headline and both calls to action", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADLINE);

  await expect(
    page.getByRole("button", { name: "Try the live demo" }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Create an account" }).first(),
  ).toBeVisible();

  // The signature: the floor plan is drawn, not an image.
  await expect(page.locator("svg .plan-envelope").first()).toBeVisible();
});

test("the sign-up call to action goes to /signup", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).first().click();
  // waitForURL, not toHaveURL: against a dev server /signup is compiled on
  // demand and the first hit can outlast the shorter expect timeout.
  await page.waitForURL(/\/signup$/);
});

test("the demo call to action posts to /api/demo/login", async ({ page }) => {
  await page.goto("/");

  const posted = page.waitForRequest(
    (request) =>
      request.url().includes("/api/demo/login") && request.method() === "POST",
  );

  await page.getByRole("button", { name: "Try the live demo" }).first().click();

  const request = await posted;
  expect(request.postData()).toContain("persona=owner");

  // Beyond here needs a seeded database. Either outcome is correct behaviour:
  // into the app when the stack is up, back to sign-in with a reason when not.
  await page.waitForURL(/\/(login|dashboard|portal)/);
});

test("has no horizontal scroll at 360px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");

  // Walk the whole page so the deferred sections lay out before measuring.
  await page.evaluate(async () => {
    const step = window.innerHeight;
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    window.scrollTo(0, 0);
  });

  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);

  // The primary action still has to be reachable on a phone.
  await expect(
    page.getByRole("button", { name: "Try the live demo" }).first(),
  ).toBeVisible();
});

test.describe("motion", () => {
  test("animates the floor plan when motion is welcome", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");

    const envelope = page.locator("svg .plan-envelope").first();
    await expect(envelope).toHaveCSS("animation-name", "plan-draw");
  });

  test("honours prefers-reduced-motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");

    const envelope = page.locator("svg .plan-envelope").first();
    await expect(envelope).toHaveCSS("animation-name", "none");

    // Not merely un-animated: the drawing is already finished and lit.
    const dashOffset = await envelope.evaluate((el) =>
      parseFloat(getComputedStyle(el).strokeDashoffset),
    );
    expect(dashOffset).toBe(0);

    const floorOpacity = await page
      .locator("svg .plan-floor")
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).opacity));
    expect(floorOpacity).toBe(1);

    // The light throws carry their rake as a presentation attribute rather
    // than a CSS opacity, so killing the animation must leave them lit at
    // whatever that attribute says — not at zero.
    const spill = await page
      .locator("svg .plan-light-spill")
      .first()
      .evaluate((el) => ({
        opacity: parseFloat(getComputedStyle(el).opacity),
        animation: getComputedStyle(el).animationName,
      }));
    expect(spill.animation).toBe("none");
    expect(spill.opacity).toBeGreaterThan(0);
  });
});
