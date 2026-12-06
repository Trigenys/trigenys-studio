import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { api, unwrap } from "./client";

export type SeasonScope = { productId: string; seriesKey: string; season: number };
export type SeasonInput = components["schemas"]["EditorialSeasonInput"];
export type SeasonDetail = components["schemas"]["EditorialSeasonDetail"];
export type EpisodeInput = components["schemas"]["EditorialEpisodeInput"];
const root = ["editorial-series"] as const;
export function useEditorialSeasons(productId: string, offset: number) {
  return useQuery({
    queryKey: [...root, productId, "list", offset],
    enabled: !!productId,
    queryFn: async () => unwrap(await api.GET("/editorial-series/{productId}", { params: { path: { productId }, query: { offset, limit: 20 } } })),
  });
}
export function useEditorialSeason(scope: SeasonScope | null) {
  return useQuery({
    queryKey: [...root, scope?.productId, scope?.seriesKey, scope?.season],
    enabled: scope !== null,
    queryFn: async () => {
      if (!scope) throw new Error("Saison non sélectionnée");
      return unwrap(await api.GET("/editorial-series/{productId}/{seriesKey}/{season}", { params: { path: scope } }));
    },
  });
}
export function useCreateEditorialSeason() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ scope, body }: { scope: SeasonScope; body: SeasonInput }) =>
      unwrap(await api.POST("/editorial-series/{productId}/{seriesKey}/{season}", { params: { path: scope }, body })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: root }),
  });
}
export function useMaterializeEditorialSeason(scope: SeasonScope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => unwrap(await api.POST("/editorial-series/{productId}/{seriesKey}/{season}/materialize", { params: { path: scope } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: root });
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      void qc.invalidateQueries({ queryKey: ["calendar"] });
    },
  });
}
