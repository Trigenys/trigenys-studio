import type { AccessPolicy } from "../src/api/role-matrix";

// What GET /access/policies answers. v3-governance.spec.ts fails as soon as it differs from the API's policy table.

const ROLES = ["admin", "operator", "reviewer"] as const;
type Scope = "organisation" | "product";
// y: within the grant's scope · g: organisation-wide grants only · p: on a product only · n: never
const CELLS: Record<string, [Scope, Scope][]> = {
  y: [["organisation", "organisation"], ["organisation", "product"], ["product", "product"]],
  g: [["organisation", "organisation"], ["organisation", "product"]],
  p: [["organisation", "product"], ["product", "product"]],
  n: [],
};

const policy = (action: string, access: string, requiresApproval = false): AccessPolicy => ({
  action,
  allowed: access.split(" ").flatMap((key, i) => CELLS[key]!.map(([grantScope, targetScope]) => ({ role: ROLES[i]!, grantScope, targetScope }))),
  requiresApproval,
});

export const accessPolicies: AccessPolicy[] = [
  policy("role.read", "y n n"),
  policy("role.grant", "y n n"),
  policy("role.revoke", "y n n"),
  policy("product.read", "y y y"),
  policy("product.manage", "y n n"),
  policy("organisation.read", "y y y"),
  policy("organisation.write", "g n n"),
  policy("content.read", "y y y"),
  policy("content.write", "y y n"),
  policy("content.review", "y n y"),
  policy("content.publish", "y y n", true),
  policy("task.archive", "y n n"),
  policy("social.read", "y y y"),
  policy("social.manage", "y n n"),
  policy("delivery.dispatch", "y n n"),
  policy("document.read", "y y y"),
  policy("document.write", "y p n"),
  policy("report.read", "y y y"),
  policy("objective.manage", "y n n"),
  policy("metrics.refresh", "y n n"),
  policy("alert.read", "y y y"),
  policy("alert.acknowledge", "y y y"),
  policy("alert.reconcile", "y n n"),
  policy("watch.read", "y n n"),
  policy("watch.write", "y n n"),
  policy("roadmap.read", "g n n"),
  policy("rnd.read", "g n n"),
  policy("rnd.write", "g n n"),
  policy("audit.read", "g n n"),
  policy("workflow.read", "g n n"),
  policy("workflow.dispatch", "g n n"),
  policy("automation.manage", "g n n"),
];
