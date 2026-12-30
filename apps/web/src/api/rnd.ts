import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";
import { nextCursor, type PageCursor } from "./cursor";

// Screen 20: /rnd/dossiers (global administrators).

export type RndDossier = components["schemas"]["RndDossier"];
export type RndDossierChanges = components["schemas"]["UpdateRndDossier"];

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
