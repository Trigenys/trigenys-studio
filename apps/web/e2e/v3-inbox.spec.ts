import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";
import { inboxItems, mockInbox } from "./inbox-fixtures";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const bell = (page: Page) => page.getByRole("button", { name: /^Boîte de réception/ });
const peek = (page: Page) => page.getByRole("dialog", { name: "Aperçu de la boîte de réception" });
const list = (page: Page) => page.getByRole("list", { name: "Éléments en attente" });
const items = (page: Page) => list(page).getByRole("button");

test.describe("Réception · Boîte de réception & cloche (screen 18)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("without inbox fixtures the bell counts the open alerts, as before", async ({ page }) => {
    await mockApi(page);
    await page.goto("/today");
    await expect(bell(page)).toHaveAccessibleName("Boîte de réception : 2 en attente");
    await expect(bell(page).locator(".topbar-badge")).not.toHaveAttribute("data-calm", "");
  });

  test("an open tab lets the database sleep: no inbox call for 10 minutes, one on return", async ({ page }) => {
    await page.clock.install();
    await mockApi(page);
    const requests = await mockInbox(page);
    await page.goto("/today");
    await expect(bell(page).locator(".topbar-badge")).toHaveText("5");
    const initial = requests.length;

    await page.clock.runFor("10:00");
    expect(requests.length).toBe(initial);

    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
    await expect.poll(() => requests.length).toBe(initial + 1);

    await page.clock.runFor("16:00");
    await expect.poll(() => requests.length).toBe(initial + 2);
  });

  test("the bell peeks at the most urgent items and closes on Escape or outside", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page);
    await page.goto("/today");
    await expect(bell(page).locator(".topbar-badge")).toHaveText("5");

    await bell(page).click();
    await expect(bell(page)).toHaveAttribute("aria-expanded", "true");
    await expect(peek(page).getByRole("list", { name: "Répartition" }).getByRole("link")).toHaveText([
      "Approbations 1",
      "Alertes 1",
      "Assignations 2",
      "Commentaires 1",
    ]);
    const peeked = peek(page).getByRole("list", { name: "Les plus urgents" }).getByRole("link");
    await expect(peeked).toHaveCount(5);
    await expect(peeked.first()).toContainText("Tâche en retard");

    await page.keyboard.press("Escape");
    await expect(peek(page)).toHaveCount(0);
    await expect(bell(page)).toBeFocused();

    await bell(page).click();
    await expect(peek(page)).toBeVisible();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(peek(page)).toHaveCount(0);
  });

  test("a peeked item opens the inbox on it, and a count opens the inbox filtered", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page);
    await page.goto("/today");
    await bell(page).click();
    await peek(page)
      .getByRole("link", { name: /Édito de novembre/ })
      .click();
    await expect(page).toHaveURL(/\/inbox\?item=approval%3A2222/);
    await expect(peek(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 2, name: "Édito de novembre" })).toBeVisible();

    await bell(page).click();
    await peek(page)
      .getByRole("link", { name: /^Assignations/ })
      .click();
    await expect(page).toHaveURL(/\/inbox\?kind=assignment$/);
    await expect(items(page)).toHaveCount(2);
  });

  test("the nav leads to the inbox; kind chips filter it and stay in the URL", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page);
    await page.goto("/today");
    await page.getByRole("navigation", { name: "Navigation principale" }).getByRole("link", { name: "Boîte de réception" }).click();
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.getByRole("heading", { level: 1, name: "Boîte de réception" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "en attente" })).toHaveText("5 en attente · 2 urgents");
    await expect(items(page)).toHaveCount(5);
    await expect(page.getByText(/Sélectionnez un élément/)).toBeVisible();

    const filter = page.getByRole("group", { name: "Filtrer par type" });
    await filter.getByRole("button", { name: /^Commentaires/ }).click();
    await expect(page).toHaveURL(/kind=comment/);
    await expect(items(page)).toHaveCount(1);
    await expect(items(page).first()).toContainText("Peut-on citer le client");
    await filter.getByRole("button", { name: /^Tout/ }).click();
    await expect(items(page)).toHaveCount(5);
  });

  test("selecting an item shows why it is here and the one action that clears it; arrows move", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page);
    await page.goto("/inbox");
    await items(page).nth(1).click();
    await expect(items(page).nth(1)).toHaveAttribute("aria-current", "true");
    await expect(page).toHaveURL(/item=approval/);
    const card = page.getByRole("article", { name: "Édito de novembre" });
    await expect(card).toContainText("Urgent");
    await expect(card).toContainText("Vous faites partie des approbateurs");
    await expect(card.getByRole("link", { name: "Décider" })).toHaveAttribute("href", "/tasks/22222222-2222-4222-8222-222222222222");

    await page.keyboard.press("ArrowDown");
    await expect(page).toHaveURL(/item=assignment%3A1111/);
    await expect(items(page).nth(2)).toBeFocused();
    await expect(page.getByRole("article", { name: "Lancement Insight sur LinkedIn" }).getByRole("link", { name: "Ouvrir la tâche" })).toBeVisible();

    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(page).toHaveURL(/item=alert%3A/);
    await expect(page.getByRole("article").getByRole("link", { name: "Voir toutes les alertes" })).toHaveAttribute("href", "/alerts");
  });

  test("opening an item marks it read, and the marker survives a reload", async ({ page }) => {
    await mockApi(page);
    const requests = await mockInbox(page);
    await page.goto("/inbox");
    const markAll = page.getByRole("button", { name: /^Tout marquer comme lu/ });
    await expect(markAll).toHaveText("Tout marquer comme lu (5)");
    await expect(items(page).nth(1)).toHaveAccessibleName(/, non lu$/);

    await items(page).nth(1).click();
    await expect(items(page).nth(1)).not.toHaveAccessibleName(/non lu/);
    await expect(markAll).toHaveText("Tout marquer comme lu (4)");
    // Read is a personal marker: the item still waits.
    await expect(items(page)).toHaveCount(5);
    await expect.poll(() => requests.some((r) => /\/inbox\/approval(:|%3A)2222.*\/read$/.test(r.pathname))).toBe(true);

    await page.reload();
    await expect(markAll).toHaveText("Tout marquer comme lu (4)");
  });

  test("an item opened from a link is marked read too", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page);
    await page.goto("/inbox?item=approval%3A22222222-2222-4222-8222-222222222222");
    await expect(page.getByRole("button", { name: /^Tout marquer comme lu/ })).toHaveText("Tout marquer comme lu (4)");
  });

  test("mark all as read follows the active filter", async ({ page }) => {
    await mockApi(page);
    const requests = await mockInbox(page);
    await page.goto("/inbox?kind=assignment");
    const markAll = page.getByRole("button", { name: /^Tout marquer comme lu/ });
    await expect(markAll).toHaveText("Tout marquer comme lu (2)");
    await markAll.click();
    await expect(markAll).toBeDisabled();
    await expect.poll(() => requests.find((r) => r.pathname.endsWith("/read-all"))?.searchParams.get("kind")).toBe("assignment");

    await page.getByRole("group", { name: "Filtrer par type" }).getByRole("button", { name: /^Tout/ }).click();
    await expect(markAll).toHaveText("Tout marquer comme lu (3)");
    await markAll.click();
    await expect(markAll).toBeDisabled();
    await expect(items(page)).toHaveCount(5);
  });

  test("a failed read is rolled back, reported, and not retried in a loop", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page);
    let attempts = 0;
    await page.route(/\/inbox\/[^/]+\/read$/, (route) => {
      attempts++;
      return route.fulfill({
        status: 503,
        contentType: "application/problem+json",
        body: JSON.stringify({ type: "about:blank", title: "Read marker unavailable", status: 503 }),
      });
    });
    await page.goto("/inbox");
    await items(page).first().click();
    await expect(page.getByRole("alert").filter({ hasText: "Read marker unavailable" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Tout marquer comme lu/ })).toHaveText("Tout marquer comme lu (5)");
    const settled = attempts;
    await page.getByRole("button", { name: "Actualiser" }).click();
    await expect(page.getByRole("button", { name: "Actualiser" })).toBeEnabled();
    expect(attempts).toBe(settled);
  });

  test("a calm inbox has no urgent badge colour, an empty one says so", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page, { items: inboxItems().filter((i) => i.priority === "p3") });
    await page.goto("/today");
    await expect(bell(page).locator(".topbar-badge")).toHaveAttribute("data-calm", "");

    await mockInbox(page, { items: [] });
    await page.goto("/inbox");
    await expect(page.getByText("Rien ne vous attend", { exact: true })).toBeVisible();
    await expect(bell(page).locator(".topbar-badge")).toHaveCount(0);
    await bell(page).click();
    await expect(peek(page)).toContainText("Rien ne vous attend. Bonne journée.");
  });

  test("when /inbox fails the page explains it and the bell falls back to open alerts", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page, { status: 503 });
    await page.goto("/inbox");
    await expect(page.getByRole("alert").filter({ hasText: "Inbox unavailable" })).toBeVisible();
    await expect(bell(page).locator(".topbar-badge")).toHaveText("2");
    await bell(page).click();
    await expect(peek(page).getByRole("link", { name: "Voir les alertes ouvertes" })).toHaveAttribute("href", "/alerts");
  });

  test("no serious accessibility violation, list with a selection and peek open", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page);
    await page.goto("/inbox?item=comment%3Ac0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0");
    await expect(page.getByRole("article")).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await bell(page).click();
    await expect(peek(page)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});

test.describe("Réception on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the list and the detail take turns, with a way back", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page);
    await page.goto("/inbox");
    await expect(list(page)).toBeVisible();
    await items(page).first().click();
    await expect(list(page)).toBeHidden();
    await page.getByRole("button", { name: "← Retour à la liste" }).click();
    await expect(list(page)).toBeVisible();
    await expect(page).toHaveURL(/\/inbox$/);
  });

  test("the phone header links to the inbox with its count, since the bell is hidden", async ({ page }) => {
    await mockApi(page);
    await mockInbox(page);
    await page.goto("/today");
    await expect(bell(page)).toBeHidden();
    const link = page.getByRole("banner").getByRole("link", { name: /^Boîte de réception : \d+ en attente$/ });
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(40);

    await link.click();
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(list(page)).toBeVisible();
    await expect(link).toHaveAttribute("aria-current", "page");
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("before /inbox answers, the phone link counts the open alerts", async ({ page }) => {
    await mockApi(page);
    await page.goto("/today");
    await expect(page.getByRole("banner").getByRole("link", { name: "Boîte de réception : 2 en attente" })).toBeVisible();
  });
});

test.describe("Réception on a wide screen keeps the bell only", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the phone inbox link is not shown next to the bell", async ({ page }) => {
    await mockApi(page);
    await page.goto("/today");
    await expect(bell(page)).toBeVisible();
    await expect(page.locator(".inbox-link")).toBeHidden();
  });
});
