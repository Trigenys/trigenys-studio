import type { components } from "@trigenys/studio-contracts";
import type { Role } from "./directory";

// Rights come from GET /access/policies, which asks the API's own policies.
// This file only names them; it must stay free of runtime imports (the e2e reads it in Node).

export type AccessPolicy = components["schemas"]["AccessPolicy"];

/** yes: within the grant's own scope · global: organisation-wide grants only · product: on a product, never organisation-wide. */
export type Access = "yes" | "global" | "product" | "no";

export const ACCESS_LABEL: Record<Access, string> = {
  yes: "Oui",
  global: "Portée globale",
  product: "Sur un produit",
  no: "Non",
};

export function accessOf(policy: AccessPolicy, role: Role): Access {
  const can = (grantScope: "organisation" | "product", targetScope: "organisation" | "product") =>
    policy.allowed.some((a) => a.role === role && a.grantScope === grantScope && a.targetScope === targetScope);
  const organisation = can("organisation", "organisation");
  const onProduct = can("organisation", "product");
  if (!organisation && !onProduct) return "no";
  if (!organisation) return "product";
  return can("product", "product") ? "yes" : "global";
}

export const ACTION_DOMAINS: readonly { domain: string; actions: Readonly<Record<string, string>> }[] = [
  {
    domain: "Équipe et produits",
    actions: {
      "role.read": "Consulter les attributions de rôles",
      "role.grant": "Attribuer un rôle",
      "role.revoke": "Retirer un rôle",
      "product.read": "Consulter les produits",
      "product.manage": "Gérer les produits",
      "organisation.read": "Consulter l'identité de l'organisation",
      "organisation.write": "Modifier l'identité de l'organisation",
    },
  },
  {
    domain: "Contenus et diffusion",
    actions: {
      "content.read": "Consulter les contenus",
      "content.write": "Rédiger et modifier",
      "content.review": "Relire et approuver",
      "content.publish": "Publier",
      "task.archive": "Archiver une tâche inutilisée",
      "social.read": "Consulter les comptes sociaux",
      "social.manage": "Gérer les comptes sociaux",
      "delivery.dispatch": "Lancer la file de publication",
      "document.read": "Consulter les documents",
      "document.write": "Déposer et modifier des documents",
    },
  },
  {
    domain: "Pilotage",
    actions: {
      "report.read": "Consulter les rapports",
      "objective.manage": "Gérer les objectifs contractuels",
      "metrics.refresh": "Actualiser les mesures vérifiées",
      "alert.read": "Consulter les alertes",
      "alert.acknowledge": "Prendre une alerte en compte",
      "alert.reconcile": "Relancer le rapprochement des alertes",
      "watch.read": "Consulter la veille",
      "watch.write": "Alimenter la veille et ses actions",
      "roadmap.read": "Consulter les roadmaps",
      "rnd.read": "Consulter les dossiers R&D",
      "rnd.write": "Modifier les dossiers R&D",
    },
  },
  {
    domain: "Gouvernance et automatisations",
    actions: {
      "audit.read": "Consulter le journal d'audit et les intégrations",
      "workflow.read": "Consulter les automatisations",
      "workflow.dispatch": "Lancer une automatisation",
      "automation.manage": "Mettre en pause ou exécuter une automatisation",
    },
  },
];

const NOTES: Readonly<Record<string, string>> = { "content.review": "Jamais son propre contenu" };

export type MatrixRow = { id: string; label: string; policy: AccessPolicy; notes: string[] };

/** The API's actions under their domain; one it adds before this file knows it shows under « Autres ». */
export function matrixGroups(policies: readonly AccessPolicy[]): { domain: string; rows: MatrixRow[] }[] {
  const left = new Map(policies.map((p) => [p.action, p]));
  const row = (policy: AccessPolicy, label: string): MatrixRow => ({
    id: policy.action,
    label,
    policy,
    notes: [NOTES[policy.action], policy.requiresApproval ? "Après approbation" : undefined].filter((n) => n !== undefined),
  });
  const groups = ACTION_DOMAINS.map(({ domain, actions }) => ({
    domain,
    rows: Object.entries(actions).flatMap(([id, label]) => {
      const policy = left.get(id);
      left.delete(id);
      return policy ? [row(policy, label)] : [];
    }),
  }));
  groups.push({ domain: "Autres", rows: [...left.values()].map((p) => row(p, p.action)) });
  return groups.filter((g) => g.rows.length > 0);
}
