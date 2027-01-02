import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";

// Screen 18 « Boîte de réception »: what needs the caller now. The Worker derives
// it from live state, so an item leaves by itself once its cause is handled.

export type Inbox = components["schemas"]["Inbox"];
export type InboxItem = components["schemas"]["InboxItem"];
export type InboxKind = InboxItem["kind"];

export const INBOX_KEY = ["inbox"] as const;

const INBOX_REFRESH_MS = 15 * 60_000;

export function useInbox(enabled = true) {
  return useQuery<Inbox, ApiError>({
    queryKey: INBOX_KEY,
    enabled,
    // The bell lives in the shell, on every page. The interval must stay well above the
    // database's 5-minute idle suspend: a shorter one keeps it awake as long as a tab is visible.
    // Coming back to the tab refreshes at once.
    staleTime: 30_000,
    refetchInterval: INBOX_REFRESH_MS,
    refetchOnWindowFocus: true,
    queryFn: async () => unwrap(await api.GET("/inbox", { params: { query: { limit: 200 } } })),
  });
}

/** Mark items read in the cached inbox, so the dot and the counter react at once. */
function patchRead(inbox: Inbox | undefined, read: (item: InboxItem) => boolean): Inbox | undefined {
  if (!inbox) return inbox;
  const at = new Date().toISOString();
  const items = inbox.items.map((i) => (!i.read && read(i) ? { ...i, read: true, readAt: at } : i));
  return { ...inbox, items, unread: items.filter((i) => !i.read).length };
}

function useReadMutation<V>(call: (vars: V) => Promise<unknown>, read: (vars: V) => (item: InboxItem) => boolean) {
  const qc = useQueryClient();
  return useMutation<unknown, ApiError, V, { before?: Inbox }>({
    mutationFn: call,
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: INBOX_KEY });
      const before = qc.getQueryData<Inbox>(INBOX_KEY);
      qc.setQueryData<Inbox | undefined>(INBOX_KEY, (inbox) => patchRead(inbox, read(vars)));
      return { before };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(INBOX_KEY, ctx?.before),
    onSettled: () => qc.invalidateQueries({ queryKey: INBOX_KEY }),
  });
}

/** POST /inbox/{id}/read: a personal marker; the item still leaves only when handled. */
export function useMarkInboxRead() {
  return useReadMutation<string>(
    async (id) => unwrap(await api.POST("/inbox/{id}/read", { params: { path: { id } } })),
    (id) => (item) => item.id === id,
  );
}

/** POST /inbox/read-all, for one kind or the whole inbox (idempotent). */
export function useMarkAllInboxRead() {
  return useReadMutation<InboxKind | null>(
    async (kind) => unwrap(await api.POST("/inbox/read-all", { params: { query: kind ? { kind } : {} } })),
    (kind) => (item) => !kind || item.kind === kind,
  );
}

export const INBOX_KINDS: readonly {
  kind: InboxKind;
  label: string;
  one: string;
  verb: string;
}[] = [
  {
    kind: "approval",
    label: "Approbations",
    one: "Approbation",
    verb: "Décider",
  },
  { kind: "alert", label: "Alertes", one: "Alerte", verb: "Traiter l'alerte" },
  {
    kind: "assignment",
    label: "Assignations",
    one: "Assignation",
    verb: "Ouvrir la tâche",
  },
  {
    kind: "comment",
    label: "Commentaires",
    one: "Commentaire",
    verb: "Répondre",
  },
];

export const kindMeta = (kind: InboxKind) => INBOX_KINDS.find((k) => k.kind === kind)!;

export const PRIORITY_LABEL: Record<InboxItem["priority"], string> = {
  p1: "Urgent",
  p2: "Important",
  p3: "Normal",
};

export const inboxTotal = (inbox: Inbox | undefined) => (inbox ? Object.values(inbox.counts).reduce((sum, n) => sum + (n ?? 0), 0) : 0);

const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

/** « il y a 5 min », « hier », « il y a 3 jours »: an inbox reads in elapsed time. */
export function sinceLabel(at: string, now = Date.now()): string {
  const minutes = Math.round((new Date(at).getTime() - now) / 60_000);
  if (Math.abs(minutes) < 1) return "à l'instant";
  if (Math.abs(minutes) < 60) return rtf.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, "hour");
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 7) return rtf.format(days, "day");
  return new Date(at).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
  });
}
