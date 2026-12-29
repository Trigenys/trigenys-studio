import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";
import { nextCursor, type PageCursor } from "./cursor";

// Screen 21: GET /approvals. `pending` = what the caller can decide, by due date;
// `decided` = decisions on every readable product, newest first, paged by `at` and `id`.

export type ApprovalQueueItem = components["schemas"]["ApprovalQueueItem"];

const PAGE_SIZE = 50;

export function usePendingApprovals() {
  return useQuery<ApprovalQueueItem[], ApiError>({
    queryKey: ["approvals", "pending"],
    staleTime: 30_000,
    queryFn: async ({ signal }) => unwrap(await api.GET("/approvals", { params: { query: { state: "pending", limit: 200 } }, signal })),
  });
}

export function useDecidedApprovals(enabled = true) {
  return useInfiniteQuery<ApprovalQueueItem[], ApiError, { pages: ApprovalQueueItem[][] }, readonly unknown[], PageCursor | undefined>({
    queryKey: ["approvals", "decided"],
    enabled,
    initialPageParam: undefined,
    getNextPageParam: (last) => nextCursor(last, PAGE_SIZE, (a) => a.at),
    queryFn: async ({ pageParam, signal }) =>
      unwrap(await api.GET("/approvals", { params: { query: { state: "decided", limit: PAGE_SIZE, ...pageParam } }, signal })),
  });
}
