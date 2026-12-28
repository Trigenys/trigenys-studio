import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";

// Screen 21: GET /approvals. `pending` = what the caller can decide, by due date;
// `decided` = decisions on every readable product, newest first, paged by `at`.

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
  return useInfiniteQuery<ApprovalQueueItem[], ApiError, { pages: ApprovalQueueItem[][] }, readonly unknown[], string | undefined>({
    queryKey: ["approvals", "decided"],
    enabled,
    initialPageParam: undefined,
    // A short page is the last one; otherwise continue strictly before the oldest `at`.
    getNextPageParam: (last) => (last.length < PAGE_SIZE ? undefined : last[last.length - 1]?.at),
    queryFn: async ({ pageParam, signal }) =>
      unwrap(await api.GET("/approvals", { params: { query: { state: "decided", limit: PAGE_SIZE, before: pageParam } }, signal })),
  });
}
