import { expect, test } from "@playwright/test";

/**
 * The app boots and the public shell is intact. Landing-page behaviour lives
 * in landing.spec.ts; this is the "did anything render at all" check.
 */
test("the public shell renders", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "One app for your home and rentals.",
  );
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
});
