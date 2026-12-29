import { useInfiniteQuery } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";
import { nextCursor, type PageCursor } from "./cursor";

// Screen 20: GET /rnd/dossiers (global administrators). There is no route to read one dossier.

export type RndDossier = components["schemas"]["RndDossier"];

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
