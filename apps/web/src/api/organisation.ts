import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { api, unwrap } from "./client";

// Legal identity of the organisation. A field the API never received is null,
// and version 0 means nothing was ever written.
export type Organisation = components["schemas"]["Organisation"];
export type OrganisationUpdate = components["schemas"]["UpdateOrganisation"];

const KEY = ["organisation"] as const;

export function useOrganisation() {
  return useQuery({ queryKey: KEY, queryFn: async () => unwrap(await api.GET("/organisation")) });
}

export function useUpdateOrganisation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: OrganisationUpdate) => unwrap(await api.PATCH("/organisation", { body })),
    onSuccess: (data) => client.setQueryData(KEY, data),
  });
}
