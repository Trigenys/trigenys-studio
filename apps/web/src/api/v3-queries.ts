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
export type ProductType = NonNullable<components["schemas"]["Product"]["type"]>;

/** Portfolio strata (mockup 03), in display order; null reads « Non classé ». */
export const PRODUCT_TYPES: readonly { id: ProductType; label: string; short: string }[] = [
  { id: "PRODUCT", label: "Produits commerciaux", short: "Produit commercial" },
  { id: "SHARED_SERVICE", label: "Services techniques mutualisés", short: "Service mutualisé" },
  { id: "INTERNAL_PLATFORM", label: "Plateformes opérationnelles", short: "Plateforme opérationnelle" },
  { id: "MEDIA", label: "Média & intelligence", short: "Média & intelligence" },
  { id: "R_AND_D", label: "R&D", short: "R&D" },
];
export const UNCLASSIFIED = "Non classé";
export const productTypeLabel = (type: ProductType | null) => PRODUCT_TYPES.find((t) => t.id === type)?.short ?? UNCLASSIFIED;

export function usePortfolio() {
  return useQuery<PortfolioHealth[], ApiError>({
    queryKey: ["portfolio"],
    queryFn: async () => unwrap(await api.GET("/portfolio")),
    staleTime: 30_000,
  });
}
