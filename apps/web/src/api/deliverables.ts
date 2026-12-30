import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { type ApiError, api, idempotencyKey, unwrap } from "./client";
import { nextCursor, type PageCursor } from "./cursor";

// Screens 04 (tab) and 25: GET /deliverables, GET /deliverables/{id}, POST /deliverables/{id}/validate, /request-changes and /ci.

export type Deliverable = components["schemas"]["Deliverable"];
export type ValidateDeliverable = components["schemas"]["ValidateDeliverable"];
export type RequestChanges = components["schemas"]["RequestDeliverableChanges"];

const PAGE_SIZE = 50;
const keys = {
  all: ["deliverables"] as const,
  list: (status: Deliverable["status"] | undefined) => ["deliverables", "list", status ?? "all"] as const,
  detail: (id: string) => ["deliverables", "detail", id] as const,
};

/** Newest first, paged by `createdAt` and `id`. */
export function useDeliverables(status?: Deliverable["status"]) {
  return useInfiniteQuery<Deliverable[], ApiError, { pages: Deliverable[][] }, readonly unknown[], PageCursor | undefined>({
    queryKey: keys.list(status),
    initialPageParam: undefined,
    getNextPageParam: (last) => nextCursor(last, PAGE_SIZE, (d) => d.createdAt),
    queryFn: async ({ pageParam, signal }) =>
      unwrap(await api.GET("/deliverables", { params: { query: { status, limit: PAGE_SIZE, ...pageParam } }, signal })),
  });
}

export function useDeliverable(id: string) {
  return useQuery<Deliverable, ApiError>({
    queryKey: keys.detail(id),
    queryFn: async ({ signal }) => unwrap(await api.GET("/deliverables/{id}", { params: { path: { id } }, signal })),
  });
}

/** One decision on a step. A refusal (409) means the page is out of date, so it is reloaded either way. */
function useDecision<Body>(id: string, send: (body: Body) => Promise<Deliverable>) {
  const qc = useQueryClient();
  return useMutation<Deliverable, ApiError, Body>({
    mutationFn: send,
    onSuccess: (d) => qc.setQueryData(keys.detail(id), d),
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.all }),
  });
}

export const useValidateDeliverable = (id: string) =>
  useDecision<ValidateDeliverable>(id, async (body) =>
    unwrap(await api.POST("/deliverables/{id}/validate", { params: { path: { id } }, body, headers: idempotencyKey() })),
  );

/** Sends the deliverable back with what must be corrected; it returns to review when its evidence changes. */
export const useRequestChanges = (id: string) =>
  useDecision<RequestChanges>(id, async (body) =>
    unwrap(await api.POST("/deliverables/{id}/request-changes", { params: { path: { id } }, body, headers: idempotencyKey() })),
  );

/** Has the Worker read the CI of the attached pull requests again; the evidence revision does not change. */
export function useRefreshDeliverableCi(id: string) {
  const qc = useQueryClient();
  return useMutation<Deliverable, ApiError, void>({
    mutationFn: async () => unwrap(await api.POST("/deliverables/{id}/ci", { params: { path: { id } } })),
    onSuccess: (d) => {
      qc.setQueryData(keys.detail(id), d);
      // The lists carry `ready` too.
      void qc.invalidateQueries({ queryKey: [...keys.all, "list"] });
    },
  });
}

const REFUSALS: Record<string, string> = {
  "Self-approval is not allowed": "Vous avez modifié les preuves en dernier : une autre personne doit décider.",
  "Evidence incomplete": "Preuves incomplètes : chaque critère doit être prouvé et chaque pull request avoir une CI verte.",
  "Version conflict": "Les preuves ont changé entre-temps. La page est à jour : relisez-les avant de décider.",
  "Not in review": "Ce livrable n'est plus en revue.",
  "Step already decided": "Cette étape a déjà été décidée.",
  "Unknown step": "Cette étape n'existe plus sur le livrable.",
};
/** The Worker's refusal in French; other errors keep their own message. */
export const refusalText = (e: ApiError) =>
  REFUSALS[e.problem?.title ?? ""] ?? (e.status === 403 ? "Votre rôle ne permet pas de décider sur ce produit." : e.message);
