import { expect, test } from "@playwright/test";
import { mockApi, tasks } from "./api-mock";

// Visuals on a task: rendered from the product's approved brand kit, listed
// as images, discarded logically. The server's refusals surface as-is.

test("renders a visual from the approved kit and lists it", async ({ page }) => {
  await mockApi(page);
  await page.goto(`/tasks/${tasks[0]!.id}?tab=diffusion`);
  const section = page.getByRole("region", { name: "Visuels" });
  await expect(section.getByText("Aucun visuel rendu.")).toBeVisible();
  await section.getByLabel("Format").selectOption("linkedin");
  await section.getByLabel("Accroche (facultatif)").fill("Disponible aujourd'hui");
  await section.getByRole("button", { name: "Rendre le visuel" }).click();
  const list = section.getByRole("list", { name: "Visuels" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("img")).toHaveAttribute("alt", /Disponible aujourd'hui/);
  await expect(list.getByText("linkedin · variante 1 · 1200×627")).toBeVisible();
});

test("a second render of the same format is a new variant; discarding removes it", async ({ page }) => {
  await mockApi(page);
  await page.goto(`/tasks/${tasks[0]!.id}?tab=diffusion`);
  const section = page.getByRole("region", { name: "Visuels" });
  await section.getByRole("button", { name: "Rendre le visuel" }).click();
  await expect(section.getByRole("listitem")).toHaveCount(1);
  await section.getByRole("button", { name: "Rendre le visuel" }).click();
  await expect(section.getByRole("listitem")).toHaveCount(2);
  await expect(section.getByText(/variante 2/)).toBeVisible();
  await section.getByRole("button", { name: "Écarter article · variante 1" }).click();
  await expect(section.getByRole("listitem")).toHaveCount(1);
  await expect(section.getByText(/variante 1/)).toHaveCount(0);
});

test("without an approved kit the render is refused with the server's reason", async ({ page }) => {
  await mockApi(page, { approvedKit: false });
  await page.goto(`/tasks/${tasks[0]!.id}?tab=diffusion`);
  const section = page.getByRole("region", { name: "Visuels" });
  await section.getByRole("button", { name: "Rendre le visuel" }).click();
  await expect(section.getByRole("alert")).toContainText("No approved brand kit");
  await expect(section.getByText("Aucun visuel rendu.")).toBeVisible();
});

test("a reviewer sees the visuals but cannot render or discard", async ({ page }) => {
  await mockApi(page, { reviewerOnly: true });
  await page.goto(`/tasks/${tasks[0]!.id}?tab=diffusion`);
  const section = page.getByRole("region", { name: "Visuels" });
  await expect(section.getByText("Aucun visuel rendu.")).toBeVisible();
  await expect(section.getByRole("button", { name: "Rendre le visuel" })).toHaveCount(0);
});

test("operator can deposit an external visual with alt text and rights even without a kit", async ({ page }) => {
  await mockApi(page, { approvedKit: false });
  await page.goto(`/tasks/${tasks[0]!.id}?tab=diffusion`);
  const form = page.getByRole("form", { name: "Déposer un visuel externe" });
  const renderer = page.getByRole("form", { name: "Rendre un visuel" });
  await renderer.getByLabel("Format", { exact: true }).selectOption("linkedin");
  await expect(form.getByLabel("Dimensions du fichier")).toHaveValue("article");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pVUAAAAASUVORK5CYII=", "base64");
  await form.getByLabel("Image PNG").setInputFiles({name:"cover.png",mimeType:"image/png",buffer:png});
  await form.getByLabel("Description accessible de l’image (alt)").fill("Couverture éditoriale");
  await form.getByLabel("Source et droits d’utilisation").fill("Création originale de l'équipe.");
  const sent = page.waitForRequest(r => r.method()==="POST" && r.url().endsWith("/visuals"));
  await form.getByRole("button", { name:"Déposer le visuel" }).click();
  const request = await sent;
  expect(request.postDataJSON()).toMatchObject({formatId:"article",title:"Couverture éditoriale",brief:"Création originale de l'équipe.",uploadPng:png.toString("base64")});
  await expect(form.getByRole("status")).toContainText("Aucune publication effectuée");
  const list = page.getByRole("list", { name:"Visuels" });
  await expect(list.getByText(/Visuel externe/)).toBeVisible();
  await expect(list.getByText(/Création originale/)).toBeVisible();
});
