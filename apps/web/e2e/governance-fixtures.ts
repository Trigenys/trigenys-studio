import type { Page, Route } from "@playwright/test";
import type { components } from "@trigenys/studio-contracts";

type AuditEvent = components["schemas"]["AuditEvent"];
type IntegrationStatus = components["schemas"]["IntegrationStatus"];

const admin = { id: "u-admin", name: "Admin", email: "admin@trigenys.test" };
const tiffany = {
  id: "u-tiffany",
  name: "Tiffany Ngo",
  email: "tiffany@trigenys.test",
};
const ibrahim = {
  id: "u-ibrahim",
  name: "Ibrahim Sow",
  email: "ibrahim@trigenys.test",
};

const at = (minutesAgo: number) =>
  new Date(Date.UTC(2026, 11, 8, 10, 0) - minutesAgo * 60_000).toISOString();
const ev = (n: number, e: Partial<AuditEvent>): AuditEvent => ({
  id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`,
  at: at(n * 30),
  actor: ibrahim,
  action: "task.update",
  resourceType: "task",
  resourceId: `t-${n}`,
  outcome: "allowed",
  details: null,
  requestId: null,
  ...e,
});

/** Newest first, 60 events: one page of 50, then 10 older ones. */
export const auditEvents: AuditEvent[] = [
  ev(0, {
    actor: tiffany,
    action: "role.grant",
    resourceType: "role",
    resourceId: "u-nadia",
    outcome: "denied",
    details: { role: "admin", productId: null },
    requestId: "req-7f3a",
  }),
  ev(1, {
    actor: admin,
    action: "role.grant",
    resourceType: "role",
    resourceId: "u-nadia",
    details: { role: "reviewer", productId: "atelier" },
  }),
  ev(2, {
    actor: null,
    action: "notification.send",
    resourceType: "alert",
    resourceId: "a-42",
  }),
  ev(3, {
    actor: tiffany,
    action: "content.publish",
    resourceType: "content",
    resourceId: "c-9",
  }),
  ...Array.from({ length: 56 }, (_, i) => ev(4 + i, {})),
];

export const integrations: IntegrationStatus[] = [
  { kind: "publisher", mode: "live", ready: true, problem: null },
  { kind: "cms", mode: "live", ready: true, problem: null },
  { kind: "radar", mode: "mock", ready: true, problem: null },
  {
    kind: "metrics",
    mode: "live",
    ready: false,
    problem: "METRICS_API_URL is not set",
  },
  { kind: "llm", mode: "live", ready: true, problem: null },
  { kind: "email", mode: "mock", ready: true, problem: null },
  { kind: "whatsapp", mode: "mock", ready: true, problem: null },
  { kind: "media", mode: "live", ready: true, problem: null },
];

/** GET /audit-events filtered and paginated like the Worker; GET /integrations/status. */
export async function mockGovernance(
  page: Page,
  { auditStatus = 200 }: { auditStatus?: 200 | 400 } = {},
) {
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({
      status,
      contentType:
        status >= 400 ? "application/problem+json" : "application/json",
      body: JSON.stringify(body),
    });

  await page.route(/\/audit-events(\?|$)/, (route) => {
    if (auditStatus !== 200)
      return json(route, auditStatus, {
        type: "about:blank",
        title: "Invalid query",
        status: auditStatus,
      });
    const q = new URL(route.request().url()).searchParams;
    const action = q.get("action");
    const from = q.get("from");
    const to = q.get("to");
    const matching = auditEvents.filter(
      (e) =>
        (!q.get("outcome") || e.outcome === q.get("outcome")) &&
        (!q.get("actorId") || e.actor?.id === q.get("actorId")) &&
        (!action ||
          (action.endsWith(".")
            ? e.action.startsWith(action)
            : e.action === action)) &&
        (!from || e.at >= from) &&
        (!to || e.at <= to),
    );
    const start = Number(q.get("cursor") ?? 0);
    const limit = Number(q.get("limit") ?? 50);
    const items = matching.slice(start, start + limit);
    return json(route, 200, {
      items,
      nextCursor:
        start + limit < matching.length ? String(start + limit) : null,
    });
  });
  await page.route("**/integrations/status", (route) =>
    json(route, 200, integrations),
  );
}
