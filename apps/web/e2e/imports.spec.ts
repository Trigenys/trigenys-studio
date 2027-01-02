import { expect, test } from "@playwright/test";
import type { ImportItem } from "@trigenys/studio-contracts";
import { mockApi } from "./api-mock";

test("imports are previewed, synchronised, turned into a task or ignored", async ({ page }) => {
  await mockApi(page);
  await page.goto("/imports");
  await expect(page.getByRole("heading", { name: "Entrées" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Aucune entrée");

  await page.getByRole("button", { name: "Synchroniser" }).click();
  // The sync report and the (still fading) empty state are both live regions: filter.
  await expect(page.getByRole("status").filter({ hasText: "Radar Editorial OS" })).toContainText("Radar Editorial OS : 1 reçu(s), 1 nouveau(x)");
  const list = page.getByRole("list", { name: "Entrées" });
  const cards = list.locator("> li"); // each card nests its own list of sources
  await expect(cards).toHaveCount(2);

  // Provenance is shown as received: origin, date, sources.
  const topic = cards.filter({ hasText: "Les LLM en PME" });
  await expect(topic).toContainText("Radar Editorial OS · observé le");
  await expect(topic.getByRole("link", { name: "https://source.example/llm" })).toBeVisible();

  // Filter by origin.
  await page.getByRole("button", { name: "CMS Insight", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(list.getByRole("link", { name: "Neon vs Supabase" })).toHaveAttribute("href", "https://insight.example/fr/posts/neon-vs-supabase");
  await page.getByRole("button", { name: "Toutes les origines" }).click();

  // Create a task from the radar topic: it leaves the "à traiter" list.
  await topic.getByRole("button", { name: "Créer une tâche" }).click();
  await expect(cards).toHaveCount(1);
  await page.getByRole("button", { name: "Liées" }).click();
  await expect(cards.filter({ hasText: "Les LLM en PME" }).getByRole("link", { name: "Ouvrir la tâche" })).toBeVisible();

  // Ignore the article.
  await page.getByRole("button", { name: "À traiter" }).click();
  await list.getByRole("button", { name: "Ignorer" }).click();
  await expect(page.getByRole("status").last()).toContainText("Aucune entrée");
});

test("a reviewer reads the imports without acting on them", async ({ page }) => {
  await mockApi(page, { reviewerOnly: true });
  await page.goto("/imports");
  await page.getByRole("button", { name: "Liées" }).click();
  await expect(page.getByRole("button", { name: "Synchroniser" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Créer une tâche" })).toHaveCount(0);
});


test("CMS inventory separates latest revision from observed public visibility and filters server-side", async ({ page }) => {
  await mockApi(page);
  const stamp = "2026-03-01T08:00:00.000Z";
  const item = (id: string, title: string, payload: Record<string, unknown>, origin: ImportItem["origin"] = "cms"): ImportItem => ({
    id, origin, externalRef: id, title, payload, url: null, summary: "", sources: [], observedAt: stamp,
    status: "new", taskId: null, decidedBy: null, decidedAt: null, firstSeenAt: stamp, syncedAt: stamp,
  });
  const fixtures = [
    item("public-draft", "Brouillon public", { locale: "fr", status: "draft", isPublic: true }),
    item("private-draft", "Brouillon non public", { locale: "fr", status: "draft", isPublic: false }),
    item("unknown-publication", "Révision sans visibilité", { locale: "fr", status: "published" }),
    item("legacy-string", "Visibilité ancienne", { locale: "fr", isPublic: "true" }),
    item("english-public", "English public article", { locale: "en", status: "published", isPublic: true }),
    item("radar-topic", "Proposition radar", {}, "radar"),
  ];
  const queries: URLSearchParams[] = [];
  await page.route(/\/imports(\?.*)?$/, (route) => {
    // Match the shared mock convention: let Vite serve page navigation.
    if (route.request().resourceType() === "document") return route.continue();
    if (route.request().method() !== "GET") return route.fallback();
    const q = new URL(route.request().url()).searchParams;
    queries.push(q);
    const visibility = q.get("cmsVisibility");
    return route.fulfill({ json: fixtures.filter((i) => {
      if (q.get("origin") && i.origin !== q.get("origin")) return false;
      if (q.get("locale") && i.payload.locale !== q.get("locale")) return false;
      if (q.get("status") && i.status !== q.get("status")) return false;
      if (!visibility) return true;
      if (i.origin !== "cms") return false;
      return visibility === "public" ? i.payload.isPublic === true :
        visibility === "private" ? i.payload.isPublic === false : typeof i.payload.isPublic !== "boolean";
    }) });
  });
  await page.goto("/imports");
  await page.getByRole("button", { name: "CMS Insight", exact: true }).click();
  const cards = page.getByRole("list", { name: "Entrées" }).locator("> li");
  const filters = page.getByRole("navigation", { name: "Visibilité publique du CMS" });
  await expect(cards).toHaveCount(4);
  const publicDraft = cards.filter({ has: page.getByRole("heading", { name: "Brouillon public", exact: true }) });
  await expect(publicDraft).toContainText("Dernière révision : Brouillon CMS");
  await expect(publicDraft).toContainText("Visibilité publique observée : publique.");
  await expect(publicDraft.getByRole("link", { name: "Brouillon public" })).toHaveCount(0);
  await filters.getByRole("button", { name: "Public", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Brouillon public");
  expect(queries.some((q) => q.get("cmsVisibility") === "public" && q.get("locale") === "fr" && q.get("status") === "new")).toBe(true);
  await filters.getByRole("button", { name: "Non public", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Visibilité publique observée : non publique.");
  await filters.getByRole("button", { name: "Inconnue", exact: true }).click();
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: "Révision sans visibilité" })).toContainText("Visibilité publique observée : inconnue.");
  await expect(cards.filter({ hasText: "Visibilité ancienne" })).toContainText("Visibilité publique observée : inconnue.");
  await filters.getByRole("button", { name: "Public", exact: true }).click();
  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("English public article");
  expect(queries.some((q) => q.get("locale") === "en" && q.get("cmsVisibility") === "public")).toBe(true);
  await page.getByRole("button", { name: "Radar", exact: true }).click();
  await expect(filters).toHaveCount(0);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Proposition radar");
  expect(queries.some((q) => q.get("origin") === "radar" && !q.has("cmsVisibility") && !q.has("locale"))).toBe(true);
});
