import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { decide, policies, type Action } from "../../../services/api/src/auth/rbac";
import type { Role } from "../src/api/directory";
import { accessOf, ACTION_DOMAINS } from "../src/api/role-matrix";
import { accessPolicies } from "./access-fixtures";
import { mockApi } from "./api-mock";
import { mockDirectory } from "./directory-fixtures";
import { mockGovernance } from "./governance-fixtures";

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
}

// The API is mocked: this keeps the mock, and the French labels, equal to its policy table.
test("the mocked rights and their labels match the API's policy table", () => {
  const actions = Object.keys(policies).sort();
  expect(accessPolicies.map((p) => p.action).sort()).toEqual(actions);
  expect(ACTION_DOMAINS.flatMap((group) => Object.keys(group.actions)).sort()).toEqual(actions);

  const can = (action: Action, role: Role, held: string | null, on: string | null, approved: boolean) =>
    decide(
      action,
      { userId: "u", email: "u@trigenys.test", name: "U", grants: [{ role, productId: held }] },
      { type: "task", productId: on, attributes: { approved } },
    ).allowed;

  for (const policy of accessPolicies) {
    const id = policy.action as Action;
    let needsApproval = false;
    for (const role of ["admin", "operator", "reviewer"] as const) {
      const organisation = can(id, role, null, null, true);
      const product = can(id, role, null, "p", true);
      const scoped = can(id, role, "p", "p", true);
      const expected = !organisation && !product ? "no" : !organisation ? "product" : scoped ? "yes" : "global";
      expect(accessOf(policy, role), `${id} · ${role}`).toBe(expected);
      needsApproval ||= product && !can(id, role, null, "p", false);
    }
    expect(policy.requiresApproval, id).toBe(needsApproval);
  }
});

const table = (page: Page) => page.getByRole("table");
const rows = (page: Page) => table(page).locator("tbody tr");
const auditRequest = (page: Page) =>
  page.waitForRequest((r) => r.url().includes("/audit-events"));

test.describe("Administration · Audit & intégrations (screen 15)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }, info) => {
    if (info.title.startsWith("a non-admin")) return;
    await mockApi(page, { admin: true });
    await mockDirectory(page);
    await mockGovernance(page, {
      auditStatus: info.title.includes("refused filter") ? 400 : 200,
    });
  });

  test("the audit trail is a structured, read-only table with system actors and denials called out", async ({
    page,
  }) => {
    await page.goto("/brand-kits");
    await page
      .getByRole("navigation", { name: "Navigation principale" })
      .getByRole("link", { name: "Audit & intégrations" })
      .click();
    await expect(page).toHaveURL(/\/governance$/);
    await expect(table(page).getByRole("columnheader")).toHaveText([
      "Horodatage",
      "Acteur",
      "Action",
      "Ressource",
      "Résultat",
      "Détails",
    ]);
    await expect(rows(page)).toHaveCount(50);
    await expect(
      page.getByRole("status").filter({ hasText: "événements chargés" }),
    ).toContainText("50 événements chargés · 1 refusé");
    await expect(page.getByText("Lecture seule")).toBeVisible();

    const first = rows(page).first();
    await expect(first).toContainText("Tiffany Ngo");
    await expect(first).toContainText("Refusé");
    await first.getByText("Voir").click();
    await expect(first).toContainText("req-7f3a");
    await expect(rows(page).nth(2)).toContainText("Système");
  });

  test("filters go to the API and stay in the URL; reset clears them", async ({
    page,
  }) => {
    await page.goto("/governance");
    await expect(rows(page)).toHaveCount(50);
    let req = auditRequest(page);
    await page
      .getByRole("group", { name: "Filtrer par résultat" })
      .getByRole("button", { name: "Refusés" })
      .click();
    expect(new URL((await req).url()).searchParams.get("outcome")).toBe(
      "denied",
    );
    await expect(rows(page)).toHaveCount(1);
    await expect(page).toHaveURL(/outcome=denied/);

    req = auditRequest(page);
    await page.getByRole("button", { name: "Réinitialiser" }).click();
    expect(new URL((await req).url()).searchParams.get("outcome")).toBeNull();
    await expect(rows(page)).toHaveCount(50);

    req = auditRequest(page);
    await page.getByLabel("Acteur", { exact: true }).selectOption("u-tiffany");
    expect(new URL((await req).url()).searchParams.get("actorId")).toBe(
      "u-tiffany",
    );
    await expect(rows(page)).toHaveCount(2);
  });

  test("an action filters by family prefix, and clicking an action code narrows to it exactly", async ({
    page,
  }) => {
    await page.goto("/governance");
    await expect(rows(page)).toHaveCount(50);
    let req = auditRequest(page);
    await page.getByLabel("Action", { exact: true }).selectOption("role.");
    expect(new URL((await req).url()).searchParams.get("action")).toBe("role.");
    await expect(rows(page)).toHaveCount(2);

    await page.getByLabel("Action", { exact: true }).selectOption("");
    await expect(rows(page)).toHaveCount(50);
    req = auditRequest(page);
    await rows(page)
      .nth(3)
      .getByRole("button", { name: "Filtrer sur l'action content.publish" })
      .click();
    expect(new URL((await req).url()).searchParams.get("action")).toBe(
      "content.publish",
    );
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByLabel("Action", { exact: true })).toHaveValue(
      "exact",
    );
  });

  test("a period is sent as whole local days, and an inverted one is refused before any request", async ({
    page,
  }) => {
    await page.goto("/governance");
    await expect(rows(page)).toHaveCount(50);
    const req = auditRequest(page);
    await page.getByLabel("Du", { exact: true }).fill("2026-12-08");
    const from = new URL((await req).url()).searchParams.get("from");
    expect(new Date(from!).getTime()).toBe(new Date(2026, 11, 8).getTime());

    let requested = false;
    page.on("request", (r) => {
      if (r.url().includes("/audit-events")) requested = true;
    });
    await page.getByLabel("Au", { exact: true }).fill("2026-12-01");
    await expect(page.getByRole("alert")).toHaveText(
      "La date de fin précède la date de début : corrigez la période.",
    );
    expect(requested).toBe(false);
  });

  test("older events load page by page until the start of the trail", async ({
    page,
  }) => {
    await page.goto("/governance");
    await expect(rows(page)).toHaveCount(50);
    const req = auditRequest(page);
    await page
      .getByRole("button", { name: "Charger les événements plus anciens" })
      .click();
    expect(new URL((await req).url()).searchParams.get("cursor")).toBe("50");
    await expect(rows(page)).toHaveCount(60);
    await expect(
      page.getByText("Début du journal atteint pour ces filtres."),
    ).toBeVisible();
  });

  test("the loaded events export as a semicolon CSV", async ({ page }) => {
    await page.goto("/governance?outcome=denied");
    await expect(rows(page)).toHaveCount(1);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exporter en CSV" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(
      /^journal-audit-\d{4}-\d{2}-\d{2}\.csv$/,
    );
    const csv = (await readFile((await file.path())!, "utf-8")).replace(
      /^﻿/,
      "",
    );
    const [header, line] = csv.split("\r\n");
    expect(header).toBe(
      "horodatage;acteur;e-mail;action;ressource;identifiant;résultat;request_id;détails",
    );
    expect(line).toContain(
      ";Tiffany Ngo;tiffany@trigenys.test;role.grant;role;u-nadia;refusé;req-7f3a;",
    );
  });

  test("a refused filter is explained", async ({ page }) => {
    await page.goto("/governance");
    await expect(page.getByRole("alert")).toContainText(
      "L'API a refusé ce filtre.",
    );
  });

  test("integrations show live, mocked and misconfigured connectors, problems first", async ({
    page,
  }) => {
    await page.goto("/governance");
    const tab = page.getByRole("tab", { name: /Intégrations/ });
    await expect(tab).toContainText("1");
    await tab.click();
    await expect(page).toHaveURL(/tab=integrations/);
    const figures = page.locator(".gov-figures dd");
    await expect(figures).toHaveText(["4", "3", "1"]);
    const cards = page
      .getByRole("list", { name: "Connecteurs" })
      .getByRole("listitem");
    await expect(cards).toHaveCount(8);
    await expect(cards.first()).toContainText("Mesure d'audience");
    await expect(cards.first()).toContainText("À configurer");
    await expect(cards.first()).toContainText("METRICS_API_URL is not set");
    await expect(cards.filter({ hasText: "Radar éditorial" })).toContainText(
      "Simulé",
    );
    await expect(
      cards.filter({ hasText: "Publication sociale" }),
    ).toContainText("Réel");
  });

  test("a non-admin is redirected and never sees the entry", async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto("/governance");
    await expect(page).toHaveURL(/\/today$/);
    await expect(
      page.getByRole("link", { name: "Audit & intégrations" }),
    ).toHaveCount(0);
  });

  test("roles show who holds what, from the directory, and what each role may do", async ({
    page,
  }) => {
    await page.goto("/governance");
    await page.getByRole("tab", { name: "Rôles & Permissions" }).click();
    await expect(page).toHaveURL(/tab=roles/);

    const tiffany = page
      .locator(".gov-members > li")
      .filter({ hasText: "Tiffany Ngo" });
    await expect(tiffany.locator(".gov-grants li")).toHaveText([
      /^Opérateur · /,
      "Relecteur · Tous les produits",
    ]);
    await expect(
      page.locator(".gov-members > li").filter({ hasText: "Nadia Eto" }),
    ).toContainText("Aucun rôle");

    await expect(table(page).locator("thead th")).toHaveText([
      "Action",
      "Administrateur",
      "Opérateur",
      "Relecteur",
    ]);
    await expect(
      rows(page).filter({ hasText: "Relire et approuver" }).locator("td"),
    ).toHaveText(["Oui", "Non", "Oui"]);
    await expect(
      rows(page).filter({ hasText: "Déposer et modifier" }).locator("td"),
    ).toHaveText(["Oui", "Sur un produit", "Non"]);
    await expect(rows(page).filter({ hasText: "Mettre en pause" }).locator("td")).toHaveText(["Portée globale", "Non", "Non"]);
    await expect(rows(page).filter({ hasText: "Publier" })).toContainText("Après approbation");
  });

  test("every tab has no serious accessibility violation", async ({
    page,
  }) => {
    await page.goto("/governance?tab=roles");
    await expect(page.locator(".gov-members > li")).toHaveCount(4);
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole("tab", { name: "Journal d'audit" }).click();
    await expect(rows(page)).toHaveCount(50);
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole("tab", { name: /Intégrations/ }).click();
    await expect(page.getByRole("list", { name: "Connecteurs" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
});
