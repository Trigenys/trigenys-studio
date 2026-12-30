import type { Page, Route } from "@playwright/test";
import type { components } from "@trigenys/studio-contracts";

type DirectoryMember = components["schemas"]["DirectoryMember"];
type DirectoryReport = components["schemas"]["DirectoryReport"];

const g = (id: string, role: "admin" | "operator" | "reviewer", productId: string | null, source: "local" | "idp" = "local") => ({ id, role, productId, source });

export const members: DirectoryMember[] = [
  { userId: "u-admin", name: "Admin", email: "admin@trigenys.test", image: null, createdAt: "2026-01-05T09:00:00.000Z", title: null, city: null, presence: null, grants: [g("00000000-0000-4000-8000-000000000001", "admin", null)] },
  {
    userId: "u-tiffany",
    name: "Tiffany Ngo",
    email: "tiffany@trigenys.test",
    image: null,
    createdAt: "2026-02-10T09:00:00.000Z",
    title: "Responsable éditoriale",
    city: "Douala",
    presence: "available",
    grants: [g("00000000-0000-4000-8000-000000000002", "operator", "insight"), g("00000000-0000-4000-8000-000000000003", "reviewer", null, "idp")],
  },
  { userId: "u-ibrahim", name: "Ibrahim Sow", email: "ibrahim@trigenys.test", image: null, createdAt: "2026-03-01T09:00:00.000Z", title: null, city: null, presence: null, grants: [g("00000000-0000-4000-8000-000000000004", "operator", "precis", "idp")] },
  { userId: "u-nadia", name: "Nadia Eto", email: "nadia@trigenys.test", image: null, createdAt: "2026-12-01T09:00:00.000Z", title: null, city: null, presence: null, grants: [] },
];

export const syncReport: DirectoryReport = { members: 4, created: 1, linked: 0, renamed: 0, rolesChanged: 2, withdrawn: 0, skipped: [{ sub: "auth|svc-bot", reason: "Compte de service sans e-mail" }] };

const problem = (status: number, title: string) => ({ type: "about:blank", title, status, detail: title });

/** Stateful directory: POST /roles and DELETE /roles/{id} change what the next GET returns, as the API. */
export async function mockDirectory(page: Page, { syncStatus = 200 }: { syncStatus?: 200 | 502 | 503 } = {}) {
  const state = members.map((m) => ({ ...m, grants: m.grants.map((x) => ({ ...x })) }));
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: status >= 400 ? "application/problem+json" : "application/json", body: body === null ? "" : JSON.stringify(body) });

  await page.route("**/directory/members", (route) => json(route, 200, state));
  await page.route(/\/directory\/members\/[^/?]+$/, (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const member = state.find((m) => m.userId === route.request().url().split("/").pop());
    if (!member) return json(route, 404, problem(404, "Unknown member"));
    const body = route.request().postDataJSON() as components["schemas"]["UpdateDirectoryMember"];
    if (Object.keys(body).length === 0) return json(route, 400, problem(400, "Nothing to change"));
    Object.assign(member, body);
    return json(route, 200, member);
  });
  await page.route("**/directory/sync", (route) =>
    syncStatus === 200 ? json(route, 200, syncReport) : json(route, syncStatus, problem(syncStatus, syncStatus === 502 ? "Auth failed" : "Not configured")),
  );
  await page.route(/\/roles$/, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON() as { userId: string; role: "admin" | "operator" | "reviewer"; productId?: string | null };
    const member = state.find((m) => m.userId === body.userId);
    if (!member) return json(route, 404, problem(404, "Unknown user"));
    const productId = body.productId ?? null;
    const existing = member.grants.find((x) => x.role === body.role && x.productId === productId);
    const assignment = (x: typeof existing & object) => ({ id: x.id, userId: member.userId, role: x.role, productId: x.productId, grantedBy: "u-admin", source: x.source, createdAt: "2026-12-08T09:00:00.000Z" });
    if (existing) return json(route, 200, assignment(existing));
    const created = g(crypto.randomUUID(), body.role, productId);
    member.grants.push(created);
    return json(route, 201, assignment(created));
  });
  await page.route(/\/roles\/[^/?]+$/, (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    const id = route.request().url().split("/").pop();
    const member = state.find((m) => m.grants.some((x) => x.id === id));
    const grant = member?.grants.find((x) => x.id === id);
    if (!member || !grant) return json(route, 404, problem(404, "Unknown assignment"));
    if (grant.source === "idp") return json(route, 409, problem(409, "Assignment managed by Trigenys Auth"));
    member.grants = member.grants.filter((x) => x.id !== id);
    return route.fulfill({ status: 204 });
  });
}
