import type { Role } from "../db/schema.ts";

export type RoleGrant = { role: Role; productId: string | null };

export type Principal = {
  userId: string;
  email: string;
  name: string;
  grants: RoleGrant[];
};

// Everything a policy may need to know about the target of an action.
// Resource loaders fill it from the database before authorization runs.
export type Resource = {
  type: string;
  id?: string;
  productId?: string | null;
  attributes?: Record<string, unknown>;
};

export type Decision = { allowed: true } | { allowed: false; reason: string };

export type Policy = (principal: Principal, resource: Resource) => Decision;

export function hasRole(principal: Principal, roles: readonly Role[], productId?: string | null): boolean {
  return principal.grants.some(
    (g) => roles.includes(g.role) && (g.productId === null || productId == null || g.productId === productId),
  );
}

const allow: Decision = { allowed: true };
const deny = (reason: string): Decision => ({ allowed: false, reason });

const isGlobalAdmin = (p: Principal) => p.grants.some((g) => g.role === "admin" && g.productId === null);

// Administration that changes who may do what: without a product the target is
// organisation-wide and needs a global administrator; with one, an administrator
// of that very product. Never "any admin somewhere", which would let a product
// administrator grant itself global rights or act on other products.
function adminOf(what: string): Policy {
  return (p, r) =>
    r.productId == null
      ? isGlobalAdmin(p) ? allow : deny(`${what} requires a global administrator`)
      : hasRole(p, ["admin"], r.productId) ? allow : deny(`${what} requires an administrator of this product`);
}

function roleOf(roles: readonly Role[], what: string): Policy {
  return (p, r) => (hasRole(p, roles, r.productId) ? allow : deny(`${what} requires one of: ${roles.join(", ")}`));
}

// Declarative policy table. Actions are "<resource>.<verb>"; the table is the
// single place product rules about who-may-do-what live.
export const policies = {
  "role.read": adminOf("Reading role assignments"),
  "role.grant": adminOf("Granting a role"),
  "role.revoke": adminOf("Revoking a role"),
  "product.read": roleOf(["admin", "operator", "reviewer"], "Reading products"),
  "product.manage": adminOf("Managing products"),
  "content.read": roleOf(["admin", "operator", "reviewer"], "Reading content"),
  "content.write": roleOf(["admin", "operator"], "Editing content"),
  "task.archive": roleOf(["admin"], "Archiving unused tasks"),
  "content.review": roleOf(["admin", "reviewer"], "Reviewing content"),
  // Publishing needs an operator *and* an approved item: approval is a state
  // of the resource, not a role, so a missing approval is a 403 as well.
  "social.read": roleOf(["admin", "operator", "reviewer"], "Reading social accounts"),
  "social.manage": roleOf(["admin"], "Managing social accounts"),
  "delivery.dispatch": roleOf(["admin"], "Running the publishing outbox"),
  "report.read": roleOf(["admin", "operator", "reviewer"], "Reading reports"),
  "objective.manage": roleOf(["admin"], "Managing contract objectives"),
  "metrics.refresh": roleOf(["admin"], "Refreshing verified metrics"),
  "alert.read": roleOf(["admin", "operator", "reviewer"], "Reading alerts"),
  "alert.acknowledge": roleOf(["admin", "operator", "reviewer"], "Acknowledging an alert"),
  "alert.reconcile": roleOf(["admin"], "Running the alert reconciliation"),
  // Watch reports carry personal job-search data: admins only.
  "workflow.read": (p) => p.grants.some(g => g.role === "admin" && g.productId === null) ? allow : deny("Global administrator required"),
  "workflow.dispatch": (p) => p.grants.some(g => g.role === "admin" && g.productId === null) ? allow : deny("Global administrator required"),
  // Library documents: organisation-wide ones (no product) are written by a global admin only.
  "document.read": roleOf(["admin", "operator", "reviewer"], "Reading documents"),
  "document.write": (p, r) =>
    r.productId == null
      ? p.grants.some(g => g.role === "admin" && g.productId === null) ? allow : deny("Global administrator required for organisation documents")
      : hasRole(p, ["admin", "operator"], r.productId) ? allow : deny("Writing documents requires one of: admin, operator"),
  // Legal identity of the organisation: readable by any role, changed by a global admin.
  "organisation.read": roleOf(["admin", "operator", "reviewer"], "Reading the organisation"),
  "organisation.write": (p) => p.grants.some(g => g.role === "admin" && g.productId === null) ? allow : deny("Global administrator required"),
  // Pausing or running a job acts on every product at once.
  "automation.manage": (p) => p.grants.some(g => g.role === "admin" && g.productId === null) ? allow : deny("Global administrator required"),
  // The audit trail and connector configuration span every product.
  "audit.read": (p) => p.grants.some(g => g.role === "admin" && g.productId === null) ? allow : deny("Global administrator required"),
  "roadmap.read": (p) => p.grants.some(g => g.role === "admin" && g.productId === null) ? allow : deny("Global administrator required"),
  // Research dossiers carry budgets and strategy: global admins only.
  "rnd.read": (p) => p.grants.some(g => g.role === "admin" && g.productId === null) ? allow : deny("Global administrator required"),
  "rnd.write": (p) => p.grants.some(g => g.role === "admin" && g.productId === null) ? allow : deny("Global administrator required"),
  // Business registers carry amounts and strategy; no product is passed, so: global admins only.
  "crm.read": adminOf("Reading the sales pipeline"),
  "crm.write": adminOf("Changing the sales pipeline"),
  "finance.read": adminOf("Reading finance figures"),
  "finance.write": adminOf("Changing finance figures"),
  "portfolio.dependency.read": adminOf("Reading product dependencies"),
  "portfolio.dependency.write": adminOf("Changing product dependencies"),
  "ai.read": adminOf("Reading the AI register"),
  "ai.write": adminOf("Changing the AI register"),
  "engineering.read": adminOf("Reading engineering decisions"),
  "engineering.write": adminOf("Changing engineering decisions"),
  "infrastructure.read": adminOf("Reading infrastructure state"),
  "watch.read": roleOf(["admin"], "Reading watch reports"),
  "watch.write": roleOf(["admin"], "Ingesting watch reports and updating their actions"),
  "content.publish": (p, r) => {
    const base = roleOf(["admin", "operator"], "Publishing content")(p, r);
    if (!base.allowed) return base;
    return r.attributes?.approved === true ? allow : deny("Content must be approved before it is published");
  },
} satisfies Record<string, Policy>;

export type Action = keyof typeof policies;

export function decide(action: Action, principal: Principal, resource: Resource): Decision {
  if (resource.attributes?.archived === true && (action === "content.write" || action === "content.review" || action === "content.publish")) return deny("Archived tasks are read-only");
  return policies[action](principal, resource);
}

// Products the principal may read; null means all of them.
export const readableProducts = (p: Principal): string[] | null =>
  p.grants.some((g) => g.productId === null) ? null : [...new Set(p.grants.map((g) => g.productId!))];
