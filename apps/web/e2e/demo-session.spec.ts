import { expect, test } from "@playwright/test";

// The local demo session serves the e2e mocks from the browser (src/demo/install.ts).
// A screen wired to the API whose mock is not registered there is broken in that session only.
test("the screens wired to the API render in the local demo session", async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("studio:demo", "1"));
  await page.goto("/engineering");
  await expect(page.locator(".eng-issue").first()).toBeVisible();
  await page.goto("/engineering?tab=deliverables");
  await expect(page.getByRole("table", { name: "Livrables" })).toBeVisible();
  await page.goto("/rnd");
  await expect(page.locator(".rnd-card").first()).toBeVisible();
});
