import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { api, unwrap, type ApiError } from "./client";

// Display preferences of the signed-in member (screen 23). The server owns the
// organisation defaults; the client never assumes a zone or a currency.
export type UserPreferences = components["schemas"]["UserPreferences"];
export type UpdateUserPreferences = components["schemas"]["UpdateUserPreferences"];

export const mePreferencesKey = ["me-preferences"] as const;

export function useMyPreferences() {
  return useQuery<UserPreferences, ApiError>({
    queryKey: mePreferencesKey,
    queryFn: async () => unwrap(await api.GET("/me/preferences")),
    staleTime: 5 * 60_000,
  });
}

export function useUpdateMyPreferences() {
  const qc = useQueryClient();
  return useMutation<UserPreferences, ApiError, UpdateUserPreferences>({
    mutationFn: async (body) => unwrap(await api.PATCH("/me/preferences", { body })),
    onSuccess: (data) => qc.setQueryData(mePreferencesKey, data),
  });
}

/**
 * The time zone dates are shown in. `null` while it is unknown, so callers
 * can wait rather than silently falling back to the browser's own zone.
 */
export function usePreferredTimeZone(): { zone: string | null; orgZone: string | null; failed: boolean } {
  const prefs = useMyPreferences();
  return { zone: prefs.data?.timeZone ?? null, orgZone: prefs.data?.defaults.timeZone ?? null, failed: prefs.isError };
}
