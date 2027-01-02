import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";

// Screen 15 « Audit & intégrations »: the audit trail as the Worker records it,
// and which connectors run live or mocked. Both are read-only, global admin.

export type AuditEvent = components["schemas"]["AuditEvent"];
export type AuditEventPage = components["schemas"]["AuditEventPage"];
export type IntegrationStatus = components["schemas"]["IntegrationStatus"];
export type Outcome = AuditEvent["outcome"];

export type AuditFilters = {
  outcome?: Outcome;
  /** Exact action, or a prefix ending with « . » (e.g. « role. »). */
  action?: string;
  actorId?: string;
  /** Inclusive local days, YYYY-MM-DD. */
  from?: string;
  to?: string;
};

const PAGE_SIZE = 50;

/** A local calendar day as the API's UTC instants: from its first to its last millisecond. */
export function dayBounds(day: string, edge: "start" | "end"): string {
  const [y, m, d] = day.split("-").map(Number);
  const local =
    edge === "start"
      ? new Date(y!, m! - 1, d!, 0, 0, 0, 0)
      : new Date(y!, m! - 1, d!, 23, 59, 59, 999);
  return local.toISOString();
}

export function useAuditEvents(filters: AuditFilters, enabled = true) {
  return useInfiniteQuery<
    AuditEventPage,
    ApiError,
    { pages: AuditEventPage[] },
    readonly unknown[],
    string | undefined
  >({
    queryKey: ["audit-events", filters],
    enabled,
    initialPageParam: undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET("/audit-events", {
          params: {
            query: {
              limit: PAGE_SIZE,
              cursor: pageParam,
              outcome: filters.outcome,
              action: filters.action || undefined,
              actorId: filters.actorId || undefined,
              from: filters.from ? dayBounds(filters.from, "start") : undefined,
              to: filters.to ? dayBounds(filters.to, "end") : undefined,
            },
          },
        }),
      ),
  });
}

export function useIntegrationsStatus(enabled = true) {
  return useQuery<IntegrationStatus[], ApiError>({
    queryKey: ["integrations", "status"],
    enabled,
    queryFn: async () => unwrap(await api.GET("/integrations/status")),
  });
}

// Families of actions, by prefix: what an investigator filters on first.
export const ACTION_FAMILIES: readonly { prefix: string; label: string }[] = [
  { prefix: "role.", label: "Rôles" },
  { prefix: "directory.", label: "Annuaire" },
  { prefix: "product.", label: "Produits" },
  { prefix: "content.", label: "Contenus" },
  { prefix: "task.", label: "Tâches" },
  { prefix: "delivery.", label: "Publications" },
  { prefix: "editorial.", label: "Éditorial" },
  { prefix: "document.", label: "Documents" },
  { prefix: "social_account.", label: "Comptes sociaux" },
  { prefix: "notification.", label: "Notifications" },
];

// What each connector does for Studio. An unknown kind still shows, by its id.
export const CONNECTORS: Record<string, { label: string; role: string; brand?: string }> = {
  publisher: {
    label: "Publication sociale",
    role: "Planifie et publie les posts approuvés (Buffer).",
    brand: "buffer",
  },
  cms: {
    label: "CMS Insight",
    role: "Reçoit les articles du blog et leurs versions.",
  },
  radar: {
    label: "Radar éditorial",
    role: "Alimente la veille et les signaux éditoriaux.",
  },
  metrics: {
    label: "Mesure d'audience",
    role: "Rapporte les performances des contenus publiés.",
  },
  llm: {
    label: "Assistant IA",
    role: "Rédige et relit des propositions, toujours soumises à validation.",
  },
  email: {
    label: "E-mail (Notify)",
    role: "Envoie les alertes et les demandes d'approbation.",
  },
  whatsapp: {
    label: "WhatsApp (Notify)",
    role: "Diffuse les annonces aux groupes de l'équipe.",
    brand: "whatsapp",
  },
  media: {
    label: "Stockage des médias",
    role: "Conserve visuels et documents versionnés.",
  },
};

const csvCell = (value: string) =>
  /[";\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/** The loaded events as CSV (« ; » separated, as French spreadsheets expect). */
export function auditCsv(events: readonly AuditEvent[]): string {
  const header = [
    "horodatage",
    "acteur",
    "e-mail",
    "action",
    "ressource",
    "identifiant",
    "résultat",
    "request_id",
    "détails",
  ];
  const rows = events.map((e) => [
    e.at,
    e.actor ? (e.actor.name ?? e.actor.id) : "Système",
    e.actor?.email ?? "",
    e.action,
    e.resourceType,
    e.resourceId ?? "",
    e.outcome === "allowed" ? "autorisé" : "refusé",
    e.requestId ?? "",
    e.details ? JSON.stringify(e.details) : "",
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n");
}

/** Readable by any signed-in role. */
export function useAccessPolicies() {
  return useQuery<components["schemas"]["AccessPolicy"][], ApiError>({
    queryKey: ["access", "policies"],
    queryFn: async () => unwrap(await api.GET("/access/policies")),
  });
}
