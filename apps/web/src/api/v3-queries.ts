import { useQuery } from "@tanstack/react-query";
import type { Approval } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";

// Hooks for the V3 screens. Each phase adds the queries it needs on top of the
// generated OpenAPI client; nothing here invents a route the contract lacks.

export function useApprovals(taskId: string, enabled = true) {
  return useQuery<Approval[], ApiError>({
    queryKey: ["task", taskId, "approvals"],
    enabled: Boolean(taskId) && enabled,
    queryFn: async () => unwrap(await api.GET("/tasks/{id}/approvals", { params: { path: { id: taskId } } })),
  });
}
