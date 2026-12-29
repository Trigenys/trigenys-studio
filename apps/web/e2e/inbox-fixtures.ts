import type { Page, Route } from "@playwright/test";
import type { components } from "@trigenys/studio-contracts";

type Inbox = components["schemas"]["Inbox"];
type InboxItem = components["schemas"]["InboxItem"];

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** A mixed inbox, most urgent first, as the Worker orders it. Task ids are the api-mock tasks. */
export const inboxItems = (): InboxItem[] => [
  {
    id: "alert:a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1",
    kind: "alert",
    priority: "p1",
    title: "Tâche en retard : Atelier Maître — rétrospective",
    detail: "L'échéance est dépassée et la tâche est encore en relecture.",
    productId: "atelier",
    taskId: "44444444-4444-4444-8444-444444444444",
    at: ago(90),
    read: false,
    readAt: null,
  },
  {
    id: "approval:22222222-2222-4222-8222-222222222222",
    kind: "approval",
    priority: "p1",
    title: "Édito de novembre",
    detail: "Votre décision est attendue pour publier la newsletter.",
    productId: "insight",
    taskId: "22222222-2222-4222-8222-222222222222",
    at: ago(25),
    read: false,
    readAt: null,
  },
  {
    id: "assignment:11111111-1111-4111-8111-111111111111",
    kind: "assignment",
    priority: "p2",
    title: "Lancement Insight sur LinkedIn",
    detail: "Échéance aujourd'hui, tâche en préparation.",
    productId: "insight",
    taskId: "11111111-1111-4111-8111-111111111111",
    at: ago(60 * 5),
    read: false,
    readAt: null,
  },
  {
    id: "assignment:55555555-5555-4555-8555-555555555555",
    kind: "assignment",
    priority: "p3",
    title: "Thread sur la qualité des données",
    detail: "Sans échéance, à qualifier.",
    productId: "insight",
    taskId: "55555555-5555-4555-8555-555555555555",
    at: ago(60 * 24 * 3),
    read: false,
    readAt: null,
  },
  {
    id: "comment:c0c0c0c0-c0c0-4c0c-8c0c-c0c0c0c0c0c0",
    kind: "comment",
    priority: "p3",
    title: "Précis : étude de cas traduction",
    detail: "Ibrahim Sow : « Peut-on citer le client nommément ? »",
    productId: "precis",
    taskId: "33333333-3333-4333-8333-333333333333",
    at: ago(12),
    read: false,
    readAt: null,
  },
];

const countsOf = (items: InboxItem[]): Inbox["counts"] => {
  const counts: Inbox["counts"] = {};
  for (const i of items) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
  return counts;
};

/**
 * Overrides the default (alerts-only) /inbox of api-mock. Register after mockApi:
 * the later route wins. Records each requested `kind` for assertions.
 */
export async function mockInbox(page: Page, { items = inboxItems(), status = 200 }: { items?: InboxItem[]; status?: number } = {}) {
  const requests: URL[] = [];
  // Stateful like the Worker: a read marker sticks across refetches.
  const state = items.map((i) => ({ ...i }));
  const readNow = (i: InboxItem) => Object.assign(i, { read: true, readAt: i.readAt ?? new Date().toISOString() });
  await page.route(/\/inbox(\?.*)?$/, (route: Route) => {
    if (route.request().resourceType() === "document") return route.continue();
    requests.push(new URL(route.request().url()));
    if (status >= 400)
      return route.fulfill({
        status,
        contentType: "application/problem+json",
        body: JSON.stringify({ type: "about:blank", title: "Inbox unavailable", status }),
      });
    const body: Inbox = { items: state, counts: countsOf(state), unread: state.filter((i) => !i.read).length };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.route(/\/inbox\/read-all(\?.*)?$/, (route: Route) => {
    requests.push(new URL(route.request().url()));
    const kind = new URL(route.request().url()).searchParams.get("kind");
    const hit = state.filter((i) => !i.read && (!kind || i.kind === kind));
    hit.forEach(readNow);
    return route.fulfill({ json: { marked: hit.length } });
  });
  await page.route(/\/inbox\/([^/?]+)\/read$/, (route: Route) => {
    requests.push(new URL(route.request().url()));
    const id = decodeURIComponent(route.request().url().match(/\/inbox\/([^/?]+)\/read$/)![1]);
    const item = state.find((i) => i.id === id);
    if (!item) return route.fulfill({ status: 404, contentType: "application/problem+json", body: JSON.stringify({ type: "about:blank", title: "Not in the inbox", status: 404 }) });
    return route.fulfill({ json: readNow(item) });
  });
  return requests;
}

type ApprovalQueueItem = components["schemas"]["ApprovalQueueItem"];

/** One approval waiting on the caller, and two already decided (newest first). */
export const approvalQueue = (): { pending: ApprovalQueueItem[]; decided: ApprovalQueueItem[] } => ({
  pending: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      state: "pending",
      taskId: "22222222-2222-4222-8222-222222222222",
      taskTitle: "Édito de novembre",
      productId: "insight",
      dueAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      at: ago(25),
      decision: null,
      comment: null,
      decidedBy: null,
    },
  ],
  decided: [
    {
      id: "d1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1",
      state: "decided",
      taskId: "33333333-3333-4333-8333-333333333333",
      taskTitle: "Carrousel rentrée",
      productId: "insight",
      dueAt: null,
      at: ago(60),
      decision: "approved",
      comment: null,
      decidedBy: { id: "u1", name: "Nadia" },
    },
    {
      id: "d2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2",
      state: "decided",
      taskId: "44444444-4444-4444-8444-444444444444",
      taskTitle: "Atelier Maître — rétrospective",
      productId: "atelier",
      dueAt: null,
      at: ago(180),
      decision: "rejected",
      comment: "Chiffres à sourcer avant publication.",
      decidedBy: { id: "u2", name: "Tiffany" },
    },
  ],
});

/** Overrides the empty GET /approvals of api-mock; records each request. */
export async function mockApprovals(page: Page, queue = approvalQueue()) {
  const requests: URL[] = [];
  await page.route(/\/approvals(\?.*)?$/, (route: Route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const state = url.searchParams.get("state") ?? "pending";
    const before = url.searchParams.get("before");
    const beforeId = url.searchParams.get("beforeId");
    const rows = (state === "decided" ? queue.decided : queue.pending).filter((a) => !before || a.at < before || (!!beforeId && a.at === before && a.id < beforeId));
    return route.fulfill({ json: rows.slice(0, Number(url.searchParams.get("limit") ?? 50)) });
  });
  return requests;
}
