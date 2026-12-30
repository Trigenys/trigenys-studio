import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { api, unwrap, type ApiError } from "./client";

// Favourite products of the signed-in member, kept by the server so they follow
// the account. The order is the member's own and every write replaces the list.
export type Favorites = components["schemas"]["Favorites"];

export const favoritesKey = ["me-favorites"] as const;

export function useFavorites() {
  return useQuery<Favorites, ApiError>({
    queryKey: favoritesKey,
    queryFn: async () => unwrap(await api.GET("/me/favorites")),
    staleTime: 5 * 60_000,
  });
}

export function useReplaceFavorites() {
  const qc = useQueryClient();
  return useMutation<Favorites, ApiError, string[]>({
    mutationFn: async (productIds) => unwrap(await api.PUT("/me/favorites", { body: { productIds } })),
    onSuccess: (data) => qc.setQueryData(favoritesKey, data),
    // A refused list usually means access changed: read again what the server keeps.
    onError: () => void qc.invalidateQueries({ queryKey: favoritesKey }),
  });
}
