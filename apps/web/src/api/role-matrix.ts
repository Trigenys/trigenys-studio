import type { Role } from "./directory";

// Copy of the API's policy table (services/api/src/auth/rbac.ts), which the API
// does not publish. e2e/v3-governance.spec.ts fails as soon as the two differ.

/** yes: within the grant's own scope · global: organisation-wide grants only · product: on a product, never organisation-wide. */
export type Access = "yes" | "global" | "product" | "no";
export type MatrixAction = { id: string; label: string; access: Record<Role, Access>; note?: string };

export const ACCESS_LABEL: Record<Access, string> = {
  yes: "Oui",
  global: "Portée globale",
  product: "Sur un produit",
  no: "Non",
};

const row = (id: string, label: string, admin: Access, operator: Access, reviewer: Access, note?: string): MatrixAction => ({
  id,
  label,
  access: { admin, operator, reviewer },
  note,
});

export const ROLE_MATRIX: readonly { domain: string; actions: readonly MatrixAction[] }[] = [
  {
    domain: "Équipe et produits",
    actions: [
      row("role.read", "Consulter les attributions de rôles", "yes", "no", "no"),
      row("role.grant", "Attribuer un rôle", "yes", "no", "no"),
      row("role.revoke", "Retirer un rôle", "yes", "no", "no"),
      row("product.read", "Consulter les produits", "yes", "yes", "yes"),
      row("product.manage", "Gérer les produits", "yes", "no", "no"),
    ],
  },
  {
    domain: "Contenus et diffusion",
    actions: [
      row("content.read", "Consulter les contenus", "yes", "yes", "yes"),
      row("content.write", "Rédiger et modifier", "yes", "yes", "no"),
      row("content.review", "Relire et approuver", "yes", "no", "yes", "Jamais son propre contenu"),
      row("content.publish", "Publier", "yes", "yes", "no", "Après approbation"),
      row("task.archive", "Archiver une tâche inutilisée", "yes", "no", "no"),
      row("social.read", "Consulter les comptes sociaux", "yes", "yes", "yes"),
      row("social.manage", "Gérer les comptes sociaux", "yes", "no", "no"),
      row("delivery.dispatch", "Lancer la file de publication", "yes", "no", "no"),
      row("document.read", "Consulter les documents", "yes", "yes", "yes"),
      row("document.write", "Déposer et modifier des documents", "yes", "product", "no"),
    ],
  },
  {
    domain: "Pilotage",
    actions: [
      row("report.read", "Consulter les rapports", "yes", "yes", "yes"),
      row("objective.manage", "Gérer les objectifs contractuels", "yes", "no", "no"),
      row("metrics.refresh", "Actualiser les mesures vérifiées", "yes", "no", "no"),
      row("alert.read", "Consulter les alertes", "yes", "yes", "yes"),
      row("alert.acknowledge", "Prendre une alerte en compte", "yes", "yes", "yes"),
      row("alert.reconcile", "Relancer le rapprochement des alertes", "yes", "no", "no"),
      row("watch.read", "Consulter la veille", "yes", "no", "no"),
      row("watch.write", "Alimenter la veille et ses actions", "yes", "no", "no"),
      row("roadmap.read", "Consulter les roadmaps", "global", "no", "no"),
    ],
  },
  {
    domain: "Gouvernance et automatisations",
    actions: [
      row("audit.read", "Consulter le journal d'audit et les intégrations", "global", "no", "no"),
      row("workflow.read", "Consulter les automatisations", "global", "no", "no"),
      row("workflow.dispatch", "Lancer une automatisation", "global", "no", "no"),
    ],
  },
];
