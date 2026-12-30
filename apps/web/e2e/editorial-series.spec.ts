import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./api-mock";

async function seriesMock(page: Page, empty = false) {
  const head = { productId: "insight", seriesKey: "industry", seriesTitle: "Stratégies industrielles", season: 1, timeZone: "Africa/Douala", version: 1, updatedAt: "2026-12-06T10:00:00Z" };
  const id = "11111111-1111-4111-8111-111111111111";
  const episode = { key: "intro", position: 1, title: "Introduction", prepareAt: "2026-12-06T10:00:00Z", reviewBy: "2026-12-08T11:00:00Z", publishAt: "2026-12-09T11:00:00Z", taskId: null as string | null, cmsRef: null as string | null, taskArchived: false, cancelledAt: null as string | null, cancellationReason: null as string | null };
  let exists = !empty;
  let creates = 0;
  let requested = false;
  const episodes = [episode];
  const additions: unknown[] = [];
  await page.route(/\/editorial-series\/insight(?:\?.*)?$/, route => route.fulfill({ json: exists ? [head] : [] }));
  await page.route("**/editorial-series/insight/industry/1", async route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      expect(body.seriesTitle).toBe("Stratégies industrielles");
      expect(body.episodes[0].key).toBe("intro");
      expect(body.episodes[0].publishAt).toBe("2026-12-09T12:00:00+01:00");
      creates++;
      exists = true;
      return route.fulfill({ status: 201, json: { created: true, version: 1 } });
    }
    return route.fulfill({ json: { ...head, episodes } });
  });
  await page.route("**/editorial-series/insight/industry/1/episodes", route => {
    const { version, ...body } = route.request().postDataJSON();
    additions.push({ ...body, version });
    const conflict = (title: string) => route.fulfill({ status: 409, json: { title, status: 409 } });
    const known = episodes.find(e => e.key === body.key);
    if (known) return known.title === body.title ? route.fulfill({ json: { changed: false, version: head.version } }) : conflict("Episode key already used by a different episode");
    if (version !== head.version) return conflict("Stale editorial season");
    episodes.push({ ...episode, ...body, position: episodes.length + 1, taskId: null, cmsRef: null, cancelledAt: null, cancellationReason: null });
    head.version += 1;
    return route.fulfill({ json: { changed: true, version: head.version } });
  });
  await page.route("**/editorial-series/insight/industry/1/materialize", route => {
    requested = true;
    episode.taskId = id;
    head.version += 1;
    return route.fulfill({ json: { version: head.version, createdTaskIds: [id], linkedTaskIds: [], expiredEpisodeKeys: [] } });
  });
  await page.route("**/editorial-series/insight/industry/1/episodes/intro", route => {
    const body = route.request().postDataJSON();
    if (body.version !== head.version) return route.fulfill({ status: 409, json: { title: "Stale version", status: 409 } });
    episode.prepareAt = new Date(body.prepareAt).toISOString();
    episode.reviewBy = new Date(body.reviewBy).toISOString();
    episode.publishAt = new Date(body.publishAt).toISOString();
    head.version += 1;
    return route.fulfill({ json: { changed: true, version: head.version } });
  });
  await page.route("**/editorial-series/insight/industry/1/episodes/intro/cancel", route => {
    const body = route.request().postDataJSON();
    episode.cancelledAt = new Date().toISOString();
    episode.cancellationReason = body.reason;
    head.version += 1;
    return route.fulfill({ json: { changed: true, version: head.version } });
  });
  await page.route("**/editorial-series/insight/industry/1/episodes/intro/cms-link", route => {
    const body = route.request().postDataJSON();
    expect(body.cmsArticleId).toBe("12345");
    expect(body.version).toBe(head.version);
    episode.cmsRef = "insight:" + body.cmsArticleId;
    head.version += 1;
    return route.fulfill({ json: { changed: true, version: head.version } });
  });
  return { created: () => creates, requested: () => requested, additions: () => additions, advanceVersion: () => { head.version += 1; } };
}
test("calendar opens the series, shows dates, and materializes without publication", async ({ page }) => {
  await mockApi(page);
  const mock = await seriesMock(page);
  await page.goto("/calendar");
  await page.getByRole("main").getByRole("link", { name: "Séries éditoriales" }).click();
  await page.getByRole("button", { name: "Voir la saison 1 — Stratégies industrielles" }).click();
  await expect(page.getByRole("list", { name: "Calendrier des épisodes" })).toContainText("Introduction");
  await expect(page.getByText("Cible de publication :", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Générer les tâches éligibles" }).click();
  await expect(page.getByRole("link", { name: "Ouvrir la tâche de production" })).toBeVisible();
  expect(mock.requested()).toBe(true);
  await expect(page.getByText("Aucune publication déclenchée.", { exact: false })).toBeVisible();
  const a11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(a11y.violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id)).toEqual([]);
});
test("reviewer can read, but cannot create or materialize", async ({ page }) => {
  await mockApi(page, { reviewerOnly: true });
  await seriesMock(page);
  await page.goto("/series");
  await page.getByRole("button", { name: "Voir la saison 1 — Stratégies industrielles" }).click();
  await expect(page.getByRole("list", { name: "Calendrier des épisodes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nouvelle saison" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Générer les tâches éligibles" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ajouter un épisode à la saison" })).toHaveCount(0);
});
test("creates a season using explicit offset dates and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockApi(page);
  const mock = await seriesMock(page, true);
  await page.goto("/series");
  await expect(page.getByText("Aucune saison sur cette page.")).toBeVisible();
  await page.getByRole("button", { name: "Nouvelle saison" }).click();
  await page.getByLabel("Titre de la série").fill("Stratégies industrielles");
  await page.getByLabel("Clé de la série").fill("industry");
  const group = page.getByRole("group", { name: "Épisode 1" });
  await group.getByLabel("Clé stable").fill("intro");
  await group.getByLabel("Titre", { exact: true }).fill("Introduction");
  await group.getByLabel("Brief").fill("Sources FR/EN");
  await group.getByLabel("Début de préparation", { exact: true }).fill("2026-12-06T12:00");
  await group.getByLabel("Relecture avant", { exact: true }).fill("2026-12-08T12:00");
  await group.getByLabel("Publication cible", { exact: true }).fill("2026-12-09T12:00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Enregistrer la saison" }).click();
  await expect(page.getByRole("list", { name: "Calendrier des épisodes" })).toBeVisible();
  expect(mock.created()).toBe(1);
});

test("replans with a captured version, handles stale state and cancels with confirmation", async ({ page }) => {
  await mockApi(page);
  const mock = await seriesMock(page);
  await page.goto("/series");
  await page.getByRole("button", { name: "Voir la saison 1 — Stratégies industrielles" }).click();
  await page.getByRole("button", { name: "Replanifier" }).click();
  await page.getByLabel("Publication cible", { exact: true }).fill("2026-12-10T12:00");
  await page.getByLabel("Motif de la décision").fill("Nouvelle date");
  mock.advanceVersion();
  await page.getByRole("button", { name: "Enregistrer la décision" }).click();
  await expect(page.getByText("La saison a changé.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Reprendre avec la version actuelle" }).click();
  await expect(page.getByLabel("Motif de la décision")).toHaveValue("");
  await page.getByLabel("Publication cible", { exact: true }).fill("2026-12-10T12:00");
  await page.getByLabel("Motif de la décision").fill("Nouvelle date validée");
  await page.getByRole("button", { name: "Enregistrer la décision" }).click();
  await expect(page.getByText("version 3", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Annuler l’épisode" }).click();
  await page.getByLabel("Motif de la décision").fill("Report du dossier");
  await expect(page.getByRole("button", { name: "Enregistrer la décision" })).toBeDisabled();
  await page.getByLabel("Je confirme l’annulation de cet épisode.").check();
  await page.getByRole("button", { name: "Enregistrer la décision" }).click();
  await expect(page.getByText("Motif : Report du dossier")).toBeVisible();
  await expect(page.getByRole("button", { name: "Replanifier" })).toHaveCount(0);
});

test("CMS association is explicit and never presented as verified publication", async ({ page }) => {
  await mockApi(page);
  await seriesMock(page);
  await page.goto("/series");
  await page.getByRole("button", { name: "Voir la saison 1 — Stratégies industrielles" }).click();
  await page.getByRole("button", { name: "Générer les tâches éligibles" }).click();
  await page.getByRole("button", { name: "Rattacher un article CMS" }).click();
  await page.getByLabel("Identifiant numérique de l’article Insight").fill("12345");
  await page.getByLabel("Motif de la décision").fill("Correspondance FR/EN");
  await expect(page.getByRole("button", { name: "Enregistrer la décision" })).toBeDisabled();
  await page.getByLabel("J’ai vérifié que les deux traductions correspondent à cet épisode.").check();
  await page.getByRole("button", { name: "Enregistrer la décision" }).click();
  await expect(page.getByText("Article CMS rattaché — publication non vérifiée")).toBeVisible();
  await expect(page.getByText("Référence CMS : insight:12345")).toBeVisible();
});

async function fillNewEpisode(page: Page, key: string, title: string) {
  const form = page.getByRole("form", { name: "Ajouter un épisode" });
  await form.getByLabel("Clé stable").fill(key);
  await form.getByLabel("Titre", { exact: true }).fill(title);
  await form.getByLabel("Brief").fill("Sources FR/EN");
  await form.getByLabel("Début de préparation", { exact: true }).fill("2027-01-04T09:00");
  await form.getByLabel("Relecture avant", { exact: true }).fill("2027-01-06T09:00");
  await form.getByLabel("Publication cible", { exact: true }).fill("2027-01-08T09:00");
}

async function openSeason(page: Page) {
  await page.goto("/series");
  await page.getByRole("button", { name: "Voir la saison 1 — Stratégies industrielles" }).click();
  await page.getByRole("button", { name: "Ajouter un épisode à la saison" }).click();
}

test("appends an episode to a season with the version read on opening", async ({ page }) => {
  await mockApi(page);
  const mock = await seriesMock(page);
  await openSeason(page);
  const save = page.getByRole("button", { name: "Enregistrer l’épisode" });
  await expect(save).toBeDisabled();
  await fillNewEpisode(page, "suite", "La suite");
  const a11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(a11y.violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await save.click();
  await expect(page.getByText("Épisode ajouté. Aucune publication déclenchée.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Calendrier des épisodes" })).toContainText("2. La suite");
  await expect(page.getByRole("form", { name: "Ajouter un épisode" })).toHaveCount(0);
  expect(mock.additions()).toEqual([{ key: "suite", title: "La suite", brief: "Sources FR/EN", prepareAt: "2027-01-04T09:00:00+01:00", reviewBy: "2027-01-06T09:00:00+01:00", publishAt: "2027-01-08T09:00:00+01:00", version: 1 }]);
});

test("adding an episode keeps the input on a stale season and names a key already used", async ({ page }) => {
  await mockApi(page);
  const mock = await seriesMock(page);
  await openSeason(page);
  await fillNewEpisode(page, "intro", "Autre titre");
  await page.getByRole("button", { name: "Enregistrer l’épisode" }).click();
  await expect(page.getByText("Cette clé désigne déjà un autre épisode", { exact: false })).toBeVisible();
  await page.getByRole("form", { name: "Ajouter un épisode" }).getByLabel("Clé stable").fill("suite");
  mock.advanceVersion();
  await page.getByRole("button", { name: "Enregistrer l’épisode" }).click();
  await expect(page.getByText("La saison a changé.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enregistrer l’épisode" })).toBeDisabled();
  await page.getByRole("button", { name: "Reprendre avec la version actuelle" }).click();
  await expect(page.getByRole("form", { name: "Ajouter un épisode" }).getByLabel("Titre", { exact: true })).toHaveValue("Autre titre");
  await page.getByRole("button", { name: "Enregistrer l’épisode" }).click();
  await expect(page.getByText("Épisode ajouté.", { exact: false })).toBeVisible();
  expect(mock.additions().at(-1)).toMatchObject({ key: "suite", version: 2 });
});
