import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";
import { nextCursor, type PageCursor } from "./cursor";

// Screen 20: /rnd/dossiers (global administrators).

export type RndDossier = components["schemas"]["RndDossier"];
export type RndDossierChanges = components["schemas"]["UpdateRndDossier"];
export type NewRndDossier = components["schemas"]["CreateRndDossier"];

export const STAGE_ORDER = ["exploration", "prototype", "transfer"] as const;
export const STAGE_LABEL: Record<RndDossier["stage"], string> = { exploration: "Exploration", prototype: "Prototype", transfer: "Transfert produit" };

const dossierKey = (id: string) => ["rnd", "dossier", id] as const;

const PAGE_SIZE = 50;

/** Newest first, paged by `createdAt` and `id`. */
export function useRndDossiers() {
  return useInfiniteQuery<RndDossier[], ApiError, { pages: RndDossier[][] }, readonly unknown[], PageCursor | undefined>({
    queryKey: ["rnd", "dossiers"],
    initialPageParam: undefined,
    getNextPageParam: (last) => nextCursor(last, PAGE_SIZE, (d) => d.createdAt),
    queryFn: async ({ pageParam, signal }) => unwrap(await api.GET("/rnd/dossiers", { params: { query: { limit: PAGE_SIZE, ...pageParam } }, signal })),
  });
}

export function useRndDossier(id: string) {
  return useQuery<RndDossier, ApiError>({
    queryKey: dossierKey(id),
    queryFn: async ({ signal }) => unwrap(await api.GET("/rnd/dossiers/{id}", { params: { path: { id } }, signal })),
  });
}

/** `key` is kept by the form for one attempt: sending it again does not open a second dossier. */
export function useCreateRndDossier() {
  const qc = useQueryClient();
  return useMutation<RndDossier, ApiError, { body: NewRndDossier; key: string }>({
    mutationFn: async ({ body, key }) => unwrap(await api.POST("/rnd/dossiers", { body, headers: { "idempotency-key": key } })),
    onSuccess: (dossier) => {
      qc.setQueryData(dossierKey(dossier.id), dossier);
      void qc.invalidateQueries({ queryKey: ["rnd", "dossiers"] });
    },
  });
}

/** The body carries the version that was read: a dossier changed in between answers 409. */
export function useUpdateRndDossier(id: string) {
  const qc = useQueryClient();
  return useMutation<RndDossier, ApiError, RndDossierChanges>({
    mutationFn: async (body) => unwrap(await api.PATCH("/rnd/dossiers/{id}", { params: { path: { id } }, body })),
    onSuccess: (dossier) => {
      qc.setQueryData(dossierKey(id), dossier);
      void qc.invalidateQueries({ queryKey: ["rnd", "dossiers"] });
    },
    onError: (e) => {
      if (e.status === 409 || e.status === 404) void qc.invalidateQueries({ queryKey: dossierKey(id) });
    },
  });
}
