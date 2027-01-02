import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { GrantRole, RoleAssignment, components } from "@trigenys/studio-contracts";
import { type ApiError, api, unwrap } from "./client";

// Team & roles (screen 12): the directory as Trigenys Auth syncs it, plus the
// local grants an administrator adds or withdraws. Grants sourced from the IdP
// are read-only here: Trigenys Auth owns them.

export type DirectoryMember = components["schemas"]["DirectoryMember"];
export type DirectoryGrant = DirectoryMember["grants"][number];
export type DirectoryReport = components["schemas"]["DirectoryReport"];
export type Role = RoleAssignment["role"];
export type MemberProfile = components["schemas"]["UpdateDirectoryMember"];
export type Presence = NonNullable<DirectoryMember["presence"]>;

export const PRESENCES: readonly { id: Presence; label: string; tone: "success" | "warn" | "neutral" }[] = [
  { id: "available", label: "Disponible", tone: "success" },
  { id: "busy", label: "Occupé", tone: "warn" },
  { id: "away", label: "Absent", tone: "neutral" },
];

export const ROLES: readonly { id: Role; label: string; plural: string; scope: string }[] = [
  { id: "admin", label: "Administrateur", plural: "Administrateurs", scope: "Gère les produits, les rôles et l'annuaire." },
  { id: "operator", label: "Opérateur", plural: "Opérateurs", scope: "Produit, planifie et publie les contenus." },
  { id: "reviewer", label: "Relecteur", plural: "Relecteurs", scope: "Relit et approuve avant publication." },
];

export const roleLabel = (role: Role) => ROLES.find((r) => r.id === role)?.label ?? role;

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("") || "?";

export const scopeName = (productId: string | null, products: readonly { id: string; name: string }[]) =>
  productId === null ? "Tous les produits" : (products.find((p) => p.id === productId)?.name ?? productId);

const directoryKey = ["directory", "members"] as const;

export function useDirectoryMembers(enabled = true) {
  return useQuery<DirectoryMember[], ApiError>({
    queryKey: directoryKey,
    enabled,
    queryFn: async () => unwrap(await api.GET("/directory/members")),
  });
}

/** POST /roles is idempotent: 201 = granted now, 200 = the member already held it. */
export function useGrantRole() {
  const qc = useQueryClient();
  return useMutation<{ assignment: RoleAssignment; created: boolean }, ApiError, GrantRole>({
    mutationFn: async (body) => {
      const result = await api.POST("/roles", { body });
      return { assignment: unwrap(result), created: result.response.status === 201 };
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: directoryKey }),
  });
}

export function useRevokeRole() {
  const qc = useQueryClient();
  return useMutation<void, ApiError, string>({
    mutationFn: async (id) => {
      await unwrap(await api.DELETE("/roles/{id}", { params: { path: { id } } }));
    },
    // A 404 means someone else already withdrew it: the list is stale either way.
    onSettled: () => void qc.invalidateQueries({ queryKey: directoryKey }),
  });
}

/** PATCH returns the whole member: it replaces its row without a refetch. */
export function useUpdateMember() {
  const qc = useQueryClient();
  return useMutation<DirectoryMember, ApiError, { userId: string; body: MemberProfile }>({
    mutationFn: async ({ userId, body }) => unwrap(await api.PATCH("/directory/members/{userId}", { params: { path: { userId } }, body })),
    onSuccess: (member) => qc.setQueryData<DirectoryMember[]>(directoryKey, (list) => list?.map((m) => (m.userId === member.userId ? member : m))),
    onError: (e) => {
      if (e.status === 404) void qc.invalidateQueries({ queryKey: directoryKey });
    },
  });
}

export function useDirectorySync() {
  const qc = useQueryClient();
  return useMutation<DirectoryReport, ApiError, void>({
    mutationFn: async () => unwrap(await api.POST("/directory/sync")),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: directoryKey });
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}
