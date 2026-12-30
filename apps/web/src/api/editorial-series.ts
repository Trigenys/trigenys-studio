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
// The series of a product, one entry per key, for pickers.
export function useSeriesOptions(productId: string) {
  return useQuery({
    queryKey: [...root, productId, "options"],
    enabled: !!productId,
    queryFn: async () => unwrap(await api.GET("/editorial-series/{productId}", { params: { path: { productId }, query: { offset: 0, limit: 100 } } })),
    select: (seasons) => [...new Map(seasons.map((s) => [s.seriesKey, s.seriesTitle])).entries()].map(([key, title]) => ({ key, title })),
    retry: false,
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

export function useAddEditorialEpisode(scope: SeasonScope) {
  const qc = useQueryClient();
  const reload = () => void qc.invalidateQueries({ queryKey: root });
  return useMutation({
    mutationFn: async (body: components["schemas"]["EditorialEpisodeAddition"]) =>
      unwrap(await api.POST("/editorial-series/{productId}/{seriesKey}/{season}/episodes", { params: { path: scope }, body })),
    onSuccess: reload,
    onError: reload,
  });
}

export type EpisodeDecision =
  | { kind: "reschedule"; episodeKey: string; body: components["schemas"]["EditorialRescheduleInput"] }
  | { kind: "cancel"; episodeKey: string; body: components["schemas"]["EditorialCancelInput"] }
  | { kind: "link"; episodeKey: string; body: components["schemas"]["EditorialCmsLinkInput"] };

export function useEditorialEpisodeDecision(scope: SeasonScope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (command: EpisodeDecision) => {
      const params = { path: { ...scope, episodeKey: command.episodeKey } };
      switch (command.kind) {
        case "reschedule": return unwrap(await api.PATCH("/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}", { params, body: command.body }));
        case "cancel": return unwrap(await api.POST("/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/cancel", { params, body: command.body }));
        case "link": return unwrap(await api.POST("/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/cms-link", { params, body: command.body }));
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: root });
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      void qc.invalidateQueries({ queryKey: ["task"] });
      void qc.invalidateQueries({ queryKey: ["calendar"] });
      void qc.invalidateQueries({ queryKey: ["imports"] });
    },
    onError: () => {
      // A stale or uncertain result requires observation, never automatic retry.
      void qc.invalidateQueries({ queryKey: root });
    },
  });
}

export function usePrepareEditorialReview(scope: SeasonScope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (episodeKey: string) => unwrap(await api.POST("/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/review", { params: { path: { ...scope, episodeKey } } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: root });
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      void qc.invalidateQueries({ queryKey: ["task"] });
    },
  });
}
