import { useQuery } from "@tanstack/react-query";
import type { Approval, components } from "@trigenys/studio-contracts";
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

export type CommandCenterData = components["schemas"]["CommandCenter"];

export function useCommandCenter() {
  return useQuery<CommandCenterData, ApiError>({
    queryKey: ["command-center"],
    queryFn: async () => unwrap(await api.GET("/command-center")),
    staleTime: 30_000,
  });
}

export type PortfolioHealth = components["schemas"]["PortfolioEntry"];

export function usePortfolio() {
  return useQuery<PortfolioHealth[], ApiError>({
    queryKey: ["portfolio"],
    queryFn: async () => unwrap(await api.GET("/portfolio")),
    staleTime: 30_000,
  });
}
