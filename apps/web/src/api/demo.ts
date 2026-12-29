// Demonstration data for the Studio V3 screens whose API does not exist yet.
// Each export is shaped like the response of the route named above it, so the
// page only swaps the constant for a query once the Worker serves that route.
// shortcut: static data, replace each constant by a useQuery when its route ships.
// A null value means "Non renseigné": the screens state missing data, they never invent it.

export type Person = { name: string };

// GET /engineering/issues
export type EngIssue = {
  id: string;
  title: string;
  priority: "P0" | "P1" | "P2";
  state: "in_progress" | "to_qualify" | "done";
  product: string;
  owner: Person | null;
  reviewer: Person | null;
  due: string | null;
  pr: number | null;
  tests: string | null;
  deliverableId: string | null;
  summary: string;
};
export const ENG_ISSUES: readonly EngIssue[] = [
  {
    id: "SCH-142",
    title: "Isolation RBAC multi-tenant",
    priority: "P0",
    state: "in_progress",
    product: "SchoolOS",
    owner: { name: "Ibrahim" },
    reviewer: { name: "Jennifer" },
    due: "2026-12-10",
    pr: 218,
    tests: "14/14",
    deliverableId: "LIV-031",
    summary: "Vérification des rôles Direction, Enseignant et Parent sur les routes API SchoolOS.",
  },
  {
    id: "SCH-145",
    title: "ADR stockage chiffré & réplication",
    priority: "P0",
    state: "in_progress",
    product: "TholosVault",
    owner: { name: "Jennifer" },
    reviewer: null,
    due: "2026-12-11",
    pr: null,
    tests: null,
    deliverableId: null,
    summary: "Décision d'architecture attendue avant le démarrage de la réplication.",
  },
  {
    id: "PRC-088",
    title: "Connecteur export comptable FCFA (XAF)",
    priority: "P1",
    state: "to_qualify",
    product: "Précis",
    owner: { name: "Ibrahim" },
    reviewer: null,
    due: "2026-12-15",
    pr: null,
    tests: null,
    deliverableId: null,
    summary: "Export des écritures vers le plan comptable OHADA.",
  },
  {
    id: "THL-031",
    title: "Rotation automatique des clés HSM",
    priority: "P2",
    state: "to_qualify",
    product: "Trigenys Sign",
    owner: null,
    reviewer: null,
    due: "2026-12-18",
    pr: null,
    tests: null,
    deliverableId: null,
    summary: "Rotation planifiée des clés de signature sans interruption.",
  },
  {
    id: "SCH-139",
    title: "Politique PostgreSQL RLS par établissement",
    priority: "P1",
    state: "done",
    product: "SchoolOS",
    owner: { name: "Ibrahim" },
    reviewer: { name: "Jennifer" },
    due: null,
    pr: 211,
    tests: "22/22",
    deliverableId: null,
    summary: "Cloisonnement des données par établissement au niveau de la base.",
  },
  {
    id: "AUT-019",
    title: "Journalisation des jetons JWT",
    priority: "P2",
    state: "done",
    product: "Trigenys Auth",
    owner: { name: "Jennifer" },
    reviewer: { name: "Ibrahim" },
    due: null,
    pr: 204,
    tests: "9/9",
    deliverableId: null,
    summary: "Trace d'émission et de révocation des jetons.",
  },
];

// GET /engineering/adrs
export type Adr = { id: string; title: string; status: "accepted" | "proposed" | "superseded"; product: string; decidedAt: string | null };
export const ADRS: readonly Adr[] = [
  { id: "ADR-012", title: "Stockage chiffré et réplication TholosVault", status: "proposed", product: "TholosVault", decidedAt: null },
  { id: "ADR-009", title: "Cloisonnement multi-tenant par RLS", status: "accepted", product: "SchoolOS", decidedAt: "2026-11-21" },
  { id: "ADR-004", title: "Sessions par cookie plutôt que jeton local", status: "superseded", product: "Trigenys Auth", decidedAt: "2026-08-02" },
];

// GET /deliverables/{id}
export type Deliverable = {
  id: string;
  title: string;
  product: string;
  status: "in_review" | "accepted" | "rejected";
  criteria: readonly { label: string; met: boolean; proof: string | null }[];
  pullRequests: readonly { number: number; title: string; ci: "success" | "failure" | "pending" }[];
  metadata: { version: string | null; commit: string | null; e2eScenarios: number | null; p95LatencyMs: number | null };
  validations: readonly { step: string; by: Person | null; at: string | null; outcome: "approved" | "pending" }[];
};
export const DELIVERABLES: readonly Deliverable[] = [
  {
    id: "LIV-031",
    title: "Isolation RBAC multi-tenant",
    product: "SchoolOS",
    status: "in_review",
    criteria: [
      { label: "Un enseignant ne lit que les classes de son établissement", met: true, proof: "PR #218 · 48 scénarios E2E" },
      { label: "Un parent ne lit que les bulletins de ses enfants", met: true, proof: "PR #218" },
      { label: "Les rôles Direction sont audités à chaque changement", met: false, proof: null },
    ],
    pullRequests: [
      { number: 218, title: "feat(auth): isolation RBAC multi-tenant", ci: "success" },
      { number: 221, title: "test(e2e): rôles Direction", ci: "pending" },
    ],
    metadata: { version: "2.14.2", commit: "a8f31c9", e2eScenarios: 48, p95LatencyMs: null },
    validations: [
      { step: "Revue sécurité", by: { name: "Jennifer" }, at: "2026-12-09", outcome: "approved" },
      { step: "Validation Direction", by: null, at: null, outcome: "pending" },
    ],
  },
];

// GET /evidence/tree and GET /evidence/files/{id}
export type EvidenceFile = { id: string; path: string; kind: "source" | "adr" | "ci"; content: string };
export const EVIDENCE = {
  branch: "main",
  commit: "a8f31c9",
  files: [
    {
      id: "rbac",
      path: "services/auth/src/rbac.ts",
      kind: "source",
      content:
        "export function canRead(role: Role, tenantId: string, resource: Resource) {\n  return resource.tenantId === tenantId && POLICY[role].includes(resource.type);\n}",
    },
    {
      id: "adr-009",
      path: "docs/adr/0009-rls-multi-tenant.md",
      kind: "adr",
      content:
        "# ADR 0009 — Cloisonnement multi-tenant par RLS\n\nStatut : accepté\n\nChaque requête porte l'établissement courant ; la base refuse toute ligne d'un autre établissement.",
    },
    { id: "ci-218", path: "ci/e2e-pr-218.log", kind: "ci", content: "Running 48 tests using 4 workers\n  48 passed (1.9m)" },
  ] satisfies EvidenceFile[] as readonly EvidenceFile[],
};

// GET /rnd/dossiers
export type RndDossier = {
  id: string;
  title: string;
  summary: string;
  scope: readonly string[];
  stage: "exploration" | "prototype" | "transfer";
  budgetXaf: number | null;
  owner: Person | null;
  adrId: string | null;
  criterion: string | null;
  benchmarks: readonly { label: string; result: string | null }[];
};
export const RND_DOSSIERS: readonly RndDossier[] = [
  {
    id: "RND-01",
    title: "Chiffrement côté client des coffres",
    summary: "Évaluer un chiffrement de bout en bout sans dégrader la recherche plein texte.",
    scope: ["SchoolOS", "TholosVault"],
    stage: "prototype",
    budgetXaf: null,
    owner: { name: "Jennifer" },
    adrId: "ADR-012",
    criterion: "Recherche plein texte conservée sur les documents chiffrés",
    benchmarks: [
      { label: "Latence de recherche chiffrée", result: null },
      { label: "Débit d'indexation", result: "1 200 documents/min" },
    ],
  },
  {
    id: "RND-02",
    title: "Résumé automatique des veilles CEMAC",
    summary: "Comparer deux modèles pour résumer les textes réglementaires en français.",
    scope: ["Trigenys Insight"],
    stage: "exploration",
    budgetXaf: null,
    owner: null,
    adrId: null,
    criterion: null,
    benchmarks: [{ label: "Fidélité au texte source", result: null }],
  },
  {
    id: "RND-03",
    title: "Signature hors ligne",
    summary: "Signer un document sans connexion puis synchroniser la preuve.",
    scope: ["Trigenys Sign"],
    stage: "transfer",
    budgetXaf: null,
    owner: { name: "Ibrahim" },
    adrId: null,
    criterion: "Preuve synchronisée dès le retour de la connexion",
    benchmarks: [{ label: "Taux de synchronisation réussie", result: "98 %" }],
  },
];

// GET /infrastructure/overview
export type ServiceHealth = {
  name: string;
  status: "nominal" | "degraded" | "down" | "unknown";
  latencyMs: number | null;
  owner: Person | null;
  note: string | null;
};
/** Simulated hour of p99 measures (one every 5 minutes), ending on the value of the KPI. */
const P99_MS = [118, 121, 117, 124, 129, 126, 133, 151, 164, 158, 149, 145, 142];
export const INFRA = {
  cluster: "prod-douala-01",
  timezone: "WAT",
  cpuPct: 29.1 as number | null,
  memoryPct: 46.9 as number | null,
  availability30dPct: 99.98 as number | null,
  p99LatencyMs: 142 as number | null,
  p99History: P99_MS.map((ms, i) => ({ at: new Date(Date.UTC(2026, 11, 10, 7, i * 5)).toISOString(), ms })),
  nodeNames: Array.from({ length: 12 }, (_, i) => `node-${String(i + 1).padStart(2, "0")}`) as readonly string[],
  nodes: { active: 12, offline: 0, degraded: ["node-06"] as readonly string[] },
  services: [
    { name: "Trigenys Auth", status: "nominal", latencyMs: 38, owner: { name: "Ibrahim" }, note: null },
    { name: "Trigenys Notify", status: "nominal", latencyMs: 64, owner: { name: "Ibrahim" }, note: null },
    { name: "Trigenys Sign", status: "nominal", latencyMs: 92, owner: { name: "Jennifer" }, note: null },
    { name: "TholosVault", status: "unknown", latencyMs: null, owner: { name: "Jennifer" }, note: "ADR requis" },
    { name: "AppFactory", status: "nominal", latencyMs: 115, owner: { name: "Ibrahim" }, note: null },
    { name: "SEO Monitor", status: "degraded", latencyMs: 142, owner: { name: "Tiffany" }, note: "Latence au-dessus du seuil sur node-06" },
  ] satisfies ServiceHealth[] as readonly ServiceHealth[],
  deployments: [
    { id: "d1", service: "Trigenys Auth", version: "v2.14.2", at: "2026-12-10T08:15:00+01:00", summary: "Déploiement RLS multi-tenant SchoolOS" },
    { id: "d2", service: "TholosVault", version: "ADR-012", at: "2026-12-09T16:40:00+01:00", summary: "Décision réplication chiffrée en attente (SCH-145)" },
    { id: "d3", service: "AppFactory", version: "Runner CI", at: "2026-12-09T11:05:00+01:00", summary: "12/12 contrôles validés sur PR #218" },
  ],
};

// GET /crm/opportunities and GET /crm/opportunities/{id}
export const CRM_STAGES = [
  { id: "prospect", label: "Prospects" },
  { id: "qualification", label: "Qualification" },
  { id: "quote_sent", label: "Devis envoyé" },
  { id: "active", label: "Contrat actif" },
] as const;
export type CrmStage = (typeof CRM_STAGES)[number]["id"];
export type Opportunity = {
  id: string;
  account: string;
  product: string;
  stage: CrmStage;
  amountXaf: number | null;
  probabilityPct: number | null;
  owner: Person;
  reference: string | null;
  deadline: string | null;
  contact: { name: string; role: string } | null;
  components: readonly { name: string; role: string }[];
  team: readonly { name: string; role: string }[];
  summary: string;
  quotes: readonly { id: string; label: string; amountXaf: number; status: "draft" | "sent" | "signed" }[];
  documents: readonly { name: string; received: boolean }[];
  risks: readonly string[];
};
export const OPPORTUNITIES: readonly Opportunity[] = [
  {
    id: "opp-b2b-douala",
    account: "Distributeurs B2B Douala",
    product: "Commerce Factory",
    stage: "prospect",
    amountXaf: null,
    probabilityPct: null,
    owner: { name: "Ibrahim" },
    reference: null,
    deadline: null,
    contact: null,
    components: [],
    team: [],
    summary: "Premier contact pris au salon de Douala ; besoin encore à cadrer.",
    quotes: [],
    documents: [],
    risks: [],
  },
  {
    id: "opp-gs-yaounde",
    account: "Groupe Scolaire Yaoundé",
    product: "SchoolOS",
    stage: "qualification",
    amountXaf: null,
    probabilityPct: 40,
    owner: { name: "Jennifer" },
    reference: null,
    deadline: null,
    contact: null,
    components: [{ name: "SchoolOS", role: "Principal" }],
    team: [{ name: "Jennifer", role: "Pilote commercial" }],
    summary: "Trois établissements, 2 400 élèves ; chiffrage en cours.",
    quotes: [],
    documents: [{ name: "Cahier des charges", received: true }],
    risks: ["Budget non confirmé par le conseil d'établissement"],
  },
  {
    id: "opp-lycees-douala",
    account: "Lycées Privés Douala",
    product: "SchoolOS",
    stage: "quote_sent",
    amountXaf: 12_500_000,
    probabilityPct: 70,
    owner: { name: "Jennifer" },
    reference: "DEV-042",
    deadline: "2027-01-15",
    contact: null,
    components: [
      { name: "SchoolOS", role: "Principal" },
      { name: "Trigenys Auth", role: "SSO" },
      { name: "Trigenys Notify", role: "SMS" },
    ],
    team: [
      { name: "Jennifer", role: "Pilote commercial" },
      { name: "Ibrahim", role: "Architecture" },
    ],
    summary: "Pilote sur deux lycées avant généralisation à la rentrée.",
    quotes: [
      { id: "DEV-042", label: "Pilote SchoolOS · 2 lycées", amountXaf: 4_500_000, status: "sent" },
      { id: "DEV-043", label: "Généralisation · 6 lycées", amountXaf: 8_000_000, status: "draft" },
    ],
    documents: [
      { name: "Registre de commerce", received: true },
      { name: "Attestation de non-redevance", received: false },
    ],
    risks: ["Attestation fiscale manquante", "Décision attendue avant le 15 janvier"],
  },
  {
    id: "opp-audit-pme",
    account: "Audit & Conformité PME",
    product: "Précis",
    stage: "active",
    amountXaf: 3_200_000,
    probabilityPct: 100,
    owner: { name: "Ibrahim" },
    reference: "CTR-018",
    deadline: null,
    contact: null,
    components: [{ name: "Précis", role: "Principal" }],
    team: [{ name: "Ibrahim", role: "Responsable" }],
    summary: "Contrat annuel signé, déploiement terminé.",
    quotes: [{ id: "CTR-018", label: "Abonnement annuel Précis", amountXaf: 3_200_000, status: "signed" }],
    documents: [{ name: "Contrat signé", received: true }],
    risks: [],
  },
];

// GET /crm/tenders
export type Tender = { id: string; title: string; buyer: string; deadline: string; status: "watching" | "preparing" | "submitted"; amountXaf: number | null };
export const TENDERS: readonly Tender[] = [
  {
    id: "AO-2026-117",
    title: "Plateforme de gestion scolaire régionale",
    buyer: "Délégation régionale du Littoral",
    deadline: "2027-01-20",
    status: "preparing",
    amountXaf: null,
  },
  {
    id: "AO-2026-131",
    title: "Dématérialisation des archives",
    buyer: "Communauté urbaine de Douala",
    deadline: "2027-02-05",
    status: "watching",
    amountXaf: 45_000_000,
  },
  {
    id: "AO-2026-098",
    title: "Signature électronique des marchés",
    buyer: "Agence de régulation CEMAC",
    deadline: "2026-12-12",
    status: "submitted",
    amountXaf: 28_000_000,
  },
];

// GET /watch/signals
export type Signal = {
  id: string;
  title: string;
  city: string;
  sector: string;
  amountXaf: number | null;
  source: string;
  status: "qualified" | "to_qualify" | "watching";
};
export const SIGNALS: readonly Signal[] = [
  { id: "SIG-401", title: "Pilote lycées privés SchoolOS", city: "Douala", sector: "EdTech", amountXaf: 4_500_000, source: "Jennifer", status: "qualified" },
  { id: "SIG-398", title: "Référentiel souveraineté scolaire", city: "Yaoundé", sector: "GovTech", amountXaf: null, source: "Veille IA", status: "to_qualify" },
  { id: "SIG-394", title: "Interopérabilité Mobile Money XAF", city: "Libreville", sector: "FinTech", amountXaf: null, source: "Ibrahim", status: "watching" },
];
/** Real city coordinates, in degrees. */
export const SIGNAL_CITIES: readonly { name: string; lat: number; lon: number }[] = [
  { name: "Douala", lat: 4.05, lon: 9.7 },
  { name: "Yaoundé", lat: 3.87, lon: 11.52 },
  { name: "Libreville", lat: 0.39, lon: 9.45 },
  { name: "Brazzaville", lat: -4.27, lon: 15.28 },
];

// GET /watch/competitors
export type CompetitorCard = {
  id: string;
  sector: string;
  title: string;
  position: string;
  tone: "success" | "warn" | "neutral";
  facts: { label: string; value: string | null }[];
};
export const COMPETITORS: readonly CompetitorCard[] = [
  {
    id: "edtech",
    sector: "EdTech",
    title: "Progiciels scolaires importés vs SchoolOS",
    position: "Avantage SchoolOS",
    tone: "success",
    facts: [{ label: "Différenciateur", value: "TholosVault + Trigenys Auth" }],
  },
  {
    id: "commerce",
    sector: "Commerce",
    title: "Solutions PME & Facturation Précis",
    position: "Pression moyenne",
    tone: "warn",
    facts: [{ label: "Synergie", value: "Précis + Commerce Factory" }],
  },
  {
    id: "regulation",
    sector: "Réglementation",
    title: "Directives protection des données CEMAC",
    position: "Veille active",
    tone: "neutral",
    facts: [{ label: "Couverture", value: "Gouvernance & Audit" }],
  },
];

// GET /portfolio/dependencies
export const SHARED_SERVICES = ["Auth", "Notify", "Sign", "AppFactory", "TholosVault", "SEO Monitor"] as const;
export type SharedService = (typeof SHARED_SERVICES)[number];
export type DependencyState = "active" | "planned" | "blocking";
export type ProductDependencies = { product: string; services: Partial<Record<SharedService, DependencyState>> };
export const DEPENDENCIES: readonly ProductDependencies[] = [
  { product: "SchoolOS", services: { Auth: "active", Notify: "active", Sign: "planned", AppFactory: "active", TholosVault: "blocking" } },
  { product: "Virtual Learn", services: { Auth: "active", Notify: "active", AppFactory: "planned", "SEO Monitor": "planned" } },
  { product: "Précis", services: { Auth: "active", Sign: "active", TholosVault: "active" } },
  { product: "Atelier Maître", services: { Auth: "active", Notify: "active", Sign: "planned" } },
  { product: "Commerce Factory", services: { Auth: "active", Notify: "planned", AppFactory: "active", "SEO Monitor": "planned" } },
  { product: "Trigenys Shopping", services: { Auth: "planned", Notify: "planned", AppFactory: "planned", "SEO Monitor": "active" } },
  { product: "Trigenys Studio", services: { Auth: "active", Notify: "active", TholosVault: "active" } },
  { product: "Editorial OS", services: { Auth: "active", "SEO Monitor": "active" } },
  { product: "Trigenys Insight", services: { Auth: "active", "SEO Monitor": "active" } },
];

// GET /finance/overview
export type ProductMargin = { product: string; revenueXaf: number | null; revenueNote: string | null; infraCostXaf: number | null; owner: Person };
export const FINANCE = {
  connector: { name: "Trigenys Flux", connected: false },
  pipelineXaf: 4_500_000 as number | null,
  pipelineNote: "Pilote SchoolOS Douala",
  revenueXaf: null as number | null,
  expensesXaf: null as number | null,
  infraCostXaf: null as number | null,
  products: [
    { product: "SchoolOS", revenueXaf: 4_500_000, revenueNote: "Devis", infraCostXaf: null, owner: { name: "Jennifer" } },
    { product: "Précis", revenueXaf: null, revenueNote: null, infraCostXaf: null, owner: { name: "Ibrahim" } },
    { product: "TholosVault", revenueXaf: null, revenueNote: "Socle interne", infraCostXaf: null, owner: { name: "Jennifer" } },
    { product: "Editorial OS", revenueXaf: null, revenueNote: "Socle interne", infraCostXaf: null, owner: { name: "Tiffany" } },
  ] satisfies ProductMargin[] as readonly ProductMargin[],
  subscriptions: [
    { label: "Cluster prod-douala-01", detail: "Auth · Notify · Sign · AppFactory", monthlyXaf: null as number | null },
    { label: "Consommation modèles IA", detail: "Veille CEMAC · Editorial OS · QA", monthlyXaf: null as number | null },
    { label: "Licences & domaines", detail: "Facturation Trigenys Flux", monthlyXaf: null as number | null },
  ],
};

const xaf = new Intl.NumberFormat("fr-FR");
/** Amount in FCFA, or null when unknown (the caller renders "Non renseigné"). */
export const formatXaf = (n: number | null) => (n == null ? null : `${xaf.format(n)} FCFA`);

// GET /ai/agents — shortcut: static until the backend exposes supervised agents; replace by useQuery.
export interface AiAgent {
  id: string;
  name: string;
  mission: string;
  supervisor: { name: string };
  status: "active" | "paused" | "planned";
  lastRunAt: string | null;
  rule: string;
}
export const AI_AGENTS: AiAgent[] = [
  {
    id: "veille-cemac",
    name: "Agent Veille CEMAC",
    mission: "Collecte et résume les signaux réglementaires et les appels d'offres.",
    supervisor: { name: "Jennifer" },
    status: "active",
    lastRunAt: "2026-12-10T07:30:00+01:00",
    rule: "Aucune synthèse diffusée sans relecture.",
  },
  {
    id: "editorial-os",
    name: "Agent Editorial OS",
    mission: "Propose des brouillons et des déclinaisons par canal.",
    supervisor: { name: "Tiffany" },
    status: "active",
    lastRunAt: "2026-12-10T08:05:00+01:00",
    rule: "Aucune publication sans validation humaine.",
  },
  {
    id: "qa-ci",
    name: "Agent QA & CI",
    mission: "Relit les pull requests et signale les régressions.",
    supervisor: { name: "Ibrahim" },
    status: "paused",
    lastRunAt: null,
    rule: "Ne fusionne jamais ; commente seulement.",
  },
  {
    id: "synthese",
    name: "Agent Synthèse",
    mission: "Prépare le briefing hebdomadaire de la direction.",
    supervisor: { name: "Jennifer" },
    status: "planned",
    lastRunAt: null,
    rule: "Sources citées pour chaque chiffre.",
  },
];

// GET /ai/playbooks
export interface AiPlaybook {
  /** Network named in the title, for its logo. */
  brand?: string;
  id: string;
  title: string;
  agent: string;
  version: string;
  updatedAt: string | null;
}
export const AI_PLAYBOOKS: AiPlaybook[] = [
  { id: "PB-01", title: "Synthèse de veille réglementaire", agent: "Agent Veille CEMAC", version: "v3", updatedAt: "2026-12-02" },
  { id: "PB-02", brand: "linkedin", title: "Brouillon LinkedIn à partir d'un brief", agent: "Agent Editorial OS", version: "v5", updatedAt: "2026-12-08" },
  { id: "PB-03", title: "Relecture de pull request", agent: "Agent QA & CI", version: "v1", updatedAt: null },
];

// GET /ai/guardrails
export const AI_GUARDRAILS = {
  monthlyBudgetXaf: null as number | null,
  monthToDateCostXaf: null as number | null,
  rules: [
    { label: "Validation humaine avant toute publication", enforced: true },
    { label: "Validation humaine avant toute mise en production", enforced: true },
    { label: "Plafond mensuel de dépense par agent", enforced: false },
    { label: "Journal d'audit de chaque exécution", enforced: true },
  ],
};
