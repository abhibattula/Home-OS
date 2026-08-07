import { expect, test } from "@playwright/test";

test("landing page renders", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "HomeOS" }),
  ).toBeVisible();
  await expect(
    page.getByText("One app for your home and rentals."),
  ).toBeVisible();
});
