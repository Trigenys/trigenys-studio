import { BrandLogo } from "../components/BrandLogo";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import {
  ADRS,
  DELIVERABLES,
  ENG_ISSUES,
  EVIDENCE,
  INFRA,
  RND_DOSSIERS,
  formatXaf,
  type Adr,
  type Deliverable,
  type EngIssue,
  type RndDossier,
  type ServiceHealth,
} from "../api/demo";
import { LatencyChart } from "../components/LatencyChart";
import { StageSteps } from "../components/StageSteps";
import { DemoBadge, KpiGrid, UrlTabs, formatDay, orMissing } from "../components/DemoKit";
import {
  DataTable,
  EmptyState,
  KeyValueList,
  PageHeader,
  Panel,
  StatusBadge,
  TreeView,
  type BadgeTone,
  type DataColumn,
  type TreeNode,
} from "../components/ui";

// Screens 04 (engineering console), 25 (deliverable), 27 (evidence explorer), 20 (R&D) and
// 13 (infrastructure), on demonstration data.

const ISSUE_GROUPS: readonly { state: EngIssue["state"]; label: string; tone: BadgeTone }[] = [
  { state: "in_progress", label: "En cours", tone: "warn" },
  { state: "to_qualify", label: "À qualifier", tone: "neutral" },
  { state: "done", label: "Terminé", tone: "success" },
];
const PRIORITY_TONE: Record<EngIssue["priority"], BadgeTone> = { P0: "danger", P1: "warn", P2: "neutral" };
const ADR_STATUS: Record<Adr["status"], { label: string; tone: BadgeTone }> = {
  accepted: { label: "Accepté", tone: "success" },
  proposed: { label: "Proposé", tone: "warn" },
  superseded: { label: "Remplacé", tone: "neutral" },
};

const ISSUE_FILTERS: readonly { id: string; label: string; test: (i: EngIssue) => boolean }[] = [
  { id: "all", label: "Toutes", test: () => true },
  { id: "p0", label: "P0", test: (i) => i.priority === "P0" },
  { id: "pr", label: "PR liées", test: (i) => i.pr != null },
];
const byDue = (a: EngIssue, b: EngIssue) => (a.due ?? "9999").localeCompare(b.due ?? "9999");
const byPriority = (a: EngIssue, b: EngIssue) => a.priority.localeCompare(b.priority) || byDue(a, b);

function Issues() {
  const [params, setParams] = useSearchParams();
  const filter = ISSUE_FILTERS.find((f) => f.id === params.get("filter")) ?? ISSUE_FILTERS[0]!;
  const sort = params.get("sort") === "due" ? "due" : "priority";
  const visible = ENG_ISSUES.filter(filter.test).sort(sort === "due" ? byDue : byPriority);
  // The detail panel always shows a listed issue, even when a filter hides the one of the URL.
  const selected = visible.find((i) => i.id === params.get("issue")) ?? visible[0] ?? ENG_ISSUES[0]!;
  const done = ENG_ISSUES.filter((i) => i.state === "done").length;
  const set = (key: string, value: string | null) =>
    setParams(
      (p) => {
        if (value) p.set(key, value);
        else p.delete(key);
        return p;
      },
      { replace: true },
    );
  const select = (id: string) => set("issue", id);
  return (
    <div className="demo-two" data-wide-first>
      <div className="eng-groups">
        <div className="eng-tools">
          <div className="product-filter pt-strata" role="group" aria-label="Filtrer les tickets">
            {ISSUE_FILTERS.map((f) => (
              <button key={f.id} type="button" className="chip-btn" aria-pressed={f.id === filter.id} onClick={() => set("filter", f.id === "all" ? null : f.id)}>
                {f.label} ({ENG_ISSUES.filter(f.test).length})
              </button>
            ))}
          </div>
          <label className="ws-select">
            Trier par
            <select value={sort} onChange={(e) => set("sort", e.target.value === "due" ? "due" : null)}>
              <option value="priority">Priorité</option>
              <option value="due">Échéance</option>
            </select>
          </label>
          <label className="eng-cycle">
            <span>
              Progression du cycle : {done}/{ENG_ISSUES.length} terminés
            </span>
            <progress max={ENG_ISSUES.length} value={done} />
          </label>
        </div>
        {ISSUE_GROUPS.map((g) => {
          const issues = visible.filter((i) => i.state === g.state);
          return issues.length === 0 ? null : (
            <section key={g.state} aria-label={g.label}>
              <h2 className="eng-group-head">
                <StatusBadge tone={g.tone}>{g.label}</StatusBadge> <span className="muted">{issues.length}</span>
              </h2>
              <ul className="eng-issues">
                {issues.map((i) => (
                  <li key={i.id}>
                    <button type="button" className="eng-issue" aria-pressed={i.id === selected.id} onClick={() => select(i.id)}>
                      <StatusBadge tone={PRIORITY_TONE[i.priority]}>{i.priority}</StatusBadge>
                      <span className="demo-mono">{i.id}</span>
                      <span className="eng-issue-title">
                        {i.title} · {i.product}
                      </span>
                      <span className="muted">{i.owner?.name ?? "Non attribué"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <Panel title={selected.title} meta={<span className="demo-mono">{selected.id}</span>}>
        <p className="eng-summary">{selected.summary}</p>
        <KeyValueList
          label="Propriétés"
          items={[
            { label: "Produit", value: selected.product },
            { label: "Responsable", value: selected.owner?.name ?? null },
            { label: "Relecture", value: selected.reviewer?.name ?? null },
            { label: "Échéance", value: formatDay(selected.due) },
            { label: "Réalisation", value: selected.pr ? `PR #${selected.pr}${selected.tests ? ` · ${selected.tests} tests` : ""}` : null },
            { label: "Livrable", value: selected.deliverableId ? <Link to={`/deliverables/${selected.deliverableId}`}>{selected.deliverableId}</Link> : null },
          ]}
        />
      </Panel>
    </div>
  );
}

const ADR_COLUMNS: readonly DataColumn<Adr>[] = [
  { id: "id", header: "Référence", sortValue: (a) => a.id, render: (a) => <span className="demo-mono">{a.id}</span> },
  { id: "title", header: "Décision", sortValue: (a) => a.title, render: (a) => a.title },
  { id: "product", header: "Produit", sortValue: (a) => a.product, render: (a) => a.product },
  { id: "date", header: "Actée le", sortValue: (a) => a.decidedAt ?? "", render: (a) => orMissing(formatDay(a.decidedAt)) },
  { id: "status", header: "Statut", render: (a) => <StatusBadge tone={ADR_STATUS[a.status].tone}>{ADR_STATUS[a.status].label}</StatusBadge> },
];

const DELIVERABLE_STATUS: Record<Deliverable["status"], { label: string; tone: BadgeTone }> = {
  in_review: { label: "En revue", tone: "warn" },
  accepted: { label: "Accepté", tone: "success" },
  rejected: { label: "Refusé", tone: "danger" },
};
const metCount = (d: Deliverable) => d.criteria.filter((c) => c.met).length;
const DELIVERABLE_COLUMNS: readonly DataColumn<Deliverable>[] = [
  { id: "id", header: "Référence", sortValue: (d) => d.id, render: (d) => <span className="demo-mono">{d.id}</span> },
  { id: "title", header: "Livrable", sortValue: (d) => d.title, render: (d) => <Link to={`/deliverables/${d.id}`}>{d.title}</Link> },
  { id: "product", header: "Produit", sortValue: (d) => d.product, render: (d) => d.product },
  { id: "criteria", header: "Critères remplis", numeric: true, sortValue: metCount, render: (d) => `${metCount(d)}/${d.criteria.length}` },
  { id: "status", header: "Statut", render: (d) => <StatusBadge tone={DELIVERABLE_STATUS[d.status].tone}>{DELIVERABLE_STATUS[d.status].label}</StatusBadge> },
];

export function EngineeringConsolePage() {
  return (
    <>
      <PageHeader
        meta={
          <>
            <DemoBadge /> <StatusBadge><BrandLogo brand="github" size={14} />GitHub · lecture seule</StatusBadge>
          </>
        }
        title="Console d'ingénierie"
        lede="Tickets en cours, décisions d'architecture et preuves de réalisation."
      />
      <UrlTabs
        ariaLabel="Vues d'ingénierie"
        tabs={[
          { id: "issues", label: "Tickets & qualification", badge: ENG_ISSUES.length, content: <Issues /> },
          {
            id: "adr",
            label: "Registre ADR",
            badge: ADRS.length,
            content: <DataTable ariaLabel="Registre des décisions d'architecture" columns={ADR_COLUMNS} rows={ADRS} rowKey={(a) => a.id} stackable />,
          },
          {
            id: "deliverables",
            label: "Livrables",
            badge: DELIVERABLES.length,
            content: <DataTable ariaLabel="Livrables" columns={DELIVERABLE_COLUMNS} rows={DELIVERABLES} rowKey={(d) => d.id} stackable />,
          },
        ]}
      />
    </>
  );
}

const CI: Record<"success" | "failure" | "pending", { label: string; tone: BadgeTone }> = {
  success: { label: "CI verte", tone: "success" },
  failure: { label: "CI en échec", tone: "danger" },
  pending: { label: "CI en cours", tone: "warn" },
};

export function DeliverablePage() {
  const { id } = useParams();
  const d = DELIVERABLES.find((x) => x.id === id);
  if (!d)
    return (
      <EmptyState title="Livrable introuvable" description="Vérifiez la référence du livrable." action={<Link to="/engineering">Retour à la console</Link>} />
    );
  const met = metCount(d);
  const ready = met === d.criteria.length && d.pullRequests.every((p) => p.ci === "success");
  return (
    <>
      <PageHeader
        meta={
          <>
            <Link to="/engineering">Console d'ingénierie</Link> · <span className="demo-mono">{d.id}</span> · {d.product} <DemoBadge />
          </>
        }
        title={d.title}
        lede={<StatusBadge tone={DELIVERABLE_STATUS[d.status].tone}>{DELIVERABLE_STATUS[d.status].label}</StatusBadge>}
        actions={
          // Proof of done: validation stays locked until every criterion is met and every PR is green.
          <button type="button" className="btn btn-primary" disabled aria-describedby="deliverable-lock">
            Valider le livrable
          </button>
        }
      />
      <p id="deliverable-lock" className="demo-notice" role="status">
        {ready
          ? "Tous les critères sont remplis. La validation sera activée avec l'API des livrables."
          : `Validation verrouillée : ${met}/${d.criteria.length} critères remplis, toutes les PR doivent avoir une CI verte.`}
      </p>
      <div className="demo-two" data-wide-first>
        <div className="demo-stack">
          <Panel title="Critères d'acceptation" meta={`${met}/${d.criteria.length}`}>
            <ul className="demo-checks">
              {d.criteria.map((c) => (
                <li key={c.label} data-met={c.met || undefined}>
                  <StatusBadge tone={c.met ? "success" : "warn"}>{c.met ? "Rempli" : "À prouver"}</StatusBadge>
                  <span>
                    {c.label}
                    <span className="demo-sub">{c.proof ?? "Aucune preuve rattachée"}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Pull requests & preuves CI" meta={d.pullRequests.length}>
            <KeyValueList
              items={d.pullRequests.map((p) => ({
                label: (
                  <>
                    <span className="demo-mono">#{p.number}</span> {p.title}
                  </>
                ),
                value: CI[p.ci].label,
                tone: p.ci === "success" ? "success" : p.ci === "failure" ? "danger" : "warn",
              }))}
            />
            <p className="demo-foot">
              <Link to="/evidence">Ouvrir l'explorateur de preuves</Link>
            </p>
          </Panel>
        </div>
        <div className="demo-stack">
          <Panel title="Métadonnées">
            <KeyValueList
              items={[
                { label: "Version", value: d.metadata.version },
                { label: "Commit", value: d.metadata.commit ? <span className="demo-mono">{d.metadata.commit}</span> : null },
                { label: "Scénarios E2E", value: d.metadata.e2eScenarios },
                { label: "Latence p95 mesurée", value: d.metadata.p95LatencyMs == null ? null : `${d.metadata.p95LatencyMs} ms` },
              ]}
            />
          </Panel>
          <Panel title="Journal de validation">
            <KeyValueList
              items={d.validations.map((v) => ({
                label: v.outcome === "approved" ? `${v.step} · ${v.by?.name ?? "—"}, ${formatDay(v.at) ?? "date non renseignée"}` : v.step,
                value: v.outcome === "approved" ? "Approuvé" : "En attente",
                tone: v.outcome === "approved" ? "success" : "warn",
              }))}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}

const KIND_LABEL = { source: "Code source", adr: "ADR", ci: "Journal CI" } as const;

/** Folders of the evidence tree, built from the flat file paths. */
function toTree(): TreeNode[] {
  const roots: TreeNode[] = [];
  for (const f of EVIDENCE.files) {
    const parts = f.path.split("/");
    let level = roots as TreeNode[];
    parts.forEach((part, i) => {
      const leaf = i === parts.length - 1;
      const nodeId = leaf ? f.id : `dir:${parts.slice(0, i + 1).join("/")}`;
      let node = level.find((n) => n.id === nodeId);
      if (!node) {
        node = leaf ? { id: nodeId, label: part } : { id: nodeId, label: part, children: [] };
        level.push(node);
      }
      level = (node.children ?? []) as TreeNode[];
    });
  }
  return roots;
}
const EVIDENCE_TREE = toTree();
const allFolderIds = (nodes: readonly TreeNode[]): string[] => nodes.flatMap((n) => (n.children ? [n.id, ...allFolderIds(n.children)] : []));

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed"); // clipboard refused by the browser
    }
  };
  return (
    <>
      <button type="button" className="btn btn-ghost" onClick={() => void copy()}>
        Copier
      </button>
      <span role="status" className="muted">
        {state === "copied" ? "Copié" : state === "failed" ? "Copie refusée par le navigateur" : ""}
      </span>
    </>
  );
}

export function EvidencePage() {
  const [params, setParams] = useSearchParams();
  const file = EVIDENCE.files.find((f) => f.id === params.get("file")) ?? EVIDENCE.files[0]!;
  const open = (id: string) =>
    setParams(
      (p) => {
        p.set("file", id);
        return p;
      },
      { replace: true },
    );
  return (
    <>
      <PageHeader
        meta={
          <>
            <DemoBadge /> <StatusBadge>Lecture seule</StatusBadge>
          </>
        }
        title="Explorateur de preuves"
        lede={
          <>
            Branche <span className="demo-mono">{EVIDENCE.branch}</span> · commit <span className="demo-mono">{EVIDENCE.commit}</span>
          </>
        }
      />
      <div className="demo-two" data-narrow-first>
        <Panel title="Fichiers" meta={EVIDENCE.files.length}>
          <TreeView
            ariaLabel="Arborescence des preuves"
            nodes={EVIDENCE_TREE}
            selectedId={file.id}
            defaultExpandedIds={allFolderIds(EVIDENCE_TREE)}
            onSelect={(id) => {
              if (EVIDENCE.files.some((f) => f.id === id)) open(id);
            }}
          />
        </Panel>
        <Panel title={<span className="demo-mono">{file.path}</span>} meta={KIND_LABEL[file.kind]} action={<CopyButton key={file.id} text={file.content} />}>
          <pre className="demo-code" tabIndex={0} aria-label={`Contenu de ${file.path}`}>
            <code>
              {file.content.split("\n").map((line, i) => (
                <span key={i} className="code-line">
                  {line}
                  {"\n"}
                </span>
              ))}
            </code>
          </pre>
        </Panel>
      </div>
    </>
  );
}

const STAGE: Record<RndDossier["stage"], { label: string; tone: BadgeTone }> = {
  exploration: { label: "Exploration", tone: "neutral" },
  prototype: { label: "Prototype", tone: "accent" },
  transfer: { label: "Transfert produit", tone: "success" },
};
type BenchRow = { dossier: string; label: string; result: string | null };
const BENCH_COLUMNS: readonly DataColumn<BenchRow>[] = [
  { id: "dossier", header: "Dossier", sortValue: (b) => b.dossier, render: (b) => b.dossier },
  { id: "label", header: "Mesure", render: (b) => b.label },
  { id: "result", header: "Résultat", render: (b) => orMissing(b.result) },
];

export function RndPage() {
  const benchmarks: BenchRow[] = RND_DOSSIERS.flatMap((d) => d.benchmarks.map((b) => ({ dossier: d.title, ...b })));
  return (
    <>
      <PageHeader meta={<DemoBadge />} title="Dossiers R&D" lede="Recherche appliquée reliée aux produits qu'elle doit servir." />
      <UrlTabs
        ariaLabel="Vues R&D"
        tabs={[
          {
            id: "dossiers",
            label: "Dossiers",
            badge: RND_DOSSIERS.length,
            content: (
              <ul className="rnd-grid">
                {RND_DOSSIERS.map((d) => (
                  <li key={d.id} className="rnd-card">
                    <span className="rnd-card-head">
                      <span className="demo-mono">{d.id}</span>
                      <StatusBadge tone={STAGE[d.stage].tone}>{STAGE[d.stage].label}</StatusBadge>
                    </span>
                    <h2>
                      <Link to={`/rnd/${d.id}`}>{d.title}</Link>
                    </h2>
                    <p>{d.summary}</p>
                    <KeyValueList
                      items={[
                        { label: "Périmètre", value: d.scope.join(" · ") },
                        { label: "Responsable", value: d.owner?.name ?? null },
                        { label: "Budget R&D", value: formatXaf(d.budgetXaf) },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            ),
          },
          {
            id: "benchmarks",
            label: "Preuves & Benchmarks",
            badge: benchmarks.length,
            content: (
              <DataTable ariaLabel="Preuves et benchmarks" columns={BENCH_COLUMNS} rows={benchmarks} rowKey={(b) => `${b.dossier}:${b.label}`} stackable />
            ),
          },
        ]}
      />
    </>
  );
}

const STAGES = (["exploration", "prototype", "transfer"] as const).map((id) => ({ id, label: STAGE[id].label }));

export function RndDossierPage() {
  const { id } = useParams();
  const d = RND_DOSSIERS.find((x) => x.id === id);
  if (!d)
    return <EmptyState title="Dossier introuvable" description="Vérifiez la référence du dossier." action={<Link to="/rnd">Retour aux dossiers R&D</Link>} />;
  const adr = ADRS.find((a) => a.id === d.adrId);
  return (
    <>
      <PageHeader
        meta={
          <>
            <Link to="/rnd">Dossiers R&D</Link> · <span className="demo-mono">{d.id}</span> <DemoBadge />
          </>
        }
        title={d.title}
        lede={d.summary}
      />
      <StageSteps label="Avancement du dossier" stages={STAGES} current={d.stage} />
      <div className="demo-two" data-wide-first>
        <div className="demo-stack">
          <Panel title="Preuves & benchmarks" meta={d.benchmarks.length}>
            <KeyValueList items={d.benchmarks.map((b) => ({ label: b.label, value: b.result }))} />
          </Panel>
          <Panel title="Décision d'architecture">
            {adr ? (
              <KeyValueList
                items={[
                  { label: <Link to="/engineering?tab=adr">{adr.id}</Link>, value: adr.title },
                  { label: "Statut", value: ADR_STATUS[adr.status].label },
                  { label: "Actée le", value: formatDay(adr.decidedAt) },
                ]}
              />
            ) : (
              <p className="muted">Aucune décision rattachée.</p>
            )}
          </Panel>
        </div>
        <Panel title="Fiche">
          <KeyValueList
            items={[
              { label: "Responsable", value: d.owner?.name ?? null },
              { label: "Périmètre", value: d.scope.join(" · ") },
              { label: "Budget R&D", value: formatXaf(d.budgetXaf) },
              { label: "Critère de réussite", value: d.criterion },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}

const HEALTH: Record<ServiceHealth["status"], { label: string; tone: BadgeTone }> = {
  nominal: { label: "Nominal", tone: "success" },
  degraded: { label: "Dégradé", tone: "warn" },
  down: { label: "Hors ligne", tone: "danger" },
  unknown: { label: "Non mesuré", tone: "neutral" },
};
const SERVICE_COLUMNS: readonly DataColumn<ServiceHealth>[] = [
  { id: "name", header: "Service", sortValue: (s) => s.name, render: (s) => <strong>{s.name}</strong> },
  {
    id: "status",
    header: "Statut",
    sortValue: (s) => s.status,
    render: (s) => <StatusBadge tone={HEALTH[s.status].tone}>{HEALTH[s.status].label}</StatusBadge>,
  },
  {
    id: "latency",
    header: "Latence",
    numeric: true,
    sortValue: (s) => s.latencyMs ?? -1,
    render: (s) => orMissing(s.latencyMs == null ? null : `${s.latencyMs} ms`),
  },
  { id: "note", header: "Remarque", render: (s) => s.note ?? "—" },
  { id: "owner", header: "Responsable", render: (s) => orMissing(s.owner?.name) },
];
const time = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const pct = (n: number | null) => (n == null ? null : `${n.toLocaleString("fr-FR")} %`);

export function InfrastructurePage() {
  const alerts = INFRA.services.filter((s) => s.status === "degraded" || s.status === "down");
  return (
    <>
      <PageHeader
        meta={
          <>
            <span className="demo-mono">{INFRA.cluster}</span> · {INFRA.timezone} <DemoBadge />
          </>
        }
        title="Infrastructure & santé des services"
        lede="Charge du cluster, latence des services mutualisés et derniers déploiements."
      />
      <KpiGrid
        label="Indicateurs du cluster"
        items={[
          { label: "Charge CPU", value: pct(INFRA.cpuPct) },
          { label: "Mémoire", value: pct(INFRA.memoryPct) },
          { label: "Disponibilité 30 j", value: pct(INFRA.availability30dPct) },
          { label: "Latence p99 (1 h)", value: INFRA.p99LatencyMs == null ? null : `${INFRA.p99LatencyMs} ms` },
          {
            label: "Nœuds",
            value: `${INFRA.nodes.active} actifs`,
            sub: `${INFRA.nodes.offline} hors ligne${INFRA.nodes.degraded.length ? ` · dégradé : ${INFRA.nodes.degraded.join(", ")}` : ""}`,
          },
          { label: "Alertes", value: alerts.length, sub: alerts.map((s) => s.name).join(", ") || "Aucune" },
        ]}
      />
      <div className="demo-two demo-row" data-wide-first>
        <Panel title="Latence p99 sur une heure" meta="Points simulés">
          <LatencyChart label="Latence p99 du cluster, points simulés" points={INFRA.p99History} />
        </Panel>
        <Panel title="Nœuds du cluster" meta={INFRA.nodeNames.length}>
          <ul className="node-matrix" aria-label="Nœuds du cluster">
            {INFRA.nodeNames.map((n) => {
              const degraded = INFRA.nodes.degraded.includes(n);
              return (
                <li key={n} data-degraded={degraded || undefined}>
                  <span className="demo-mono">{n}</span>
                  <span>{degraded ? "Dégradé" : "Actif"}</span>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>
      <div className="demo-two" data-wide-first>
        <Panel title="Services mutualisés" meta={`${INFRA.services.length} services`} flush>
          <DataTable ariaLabel="Services mutualisés" columns={SERVICE_COLUMNS} rows={INFRA.services} rowKey={(s) => s.name} stackable />
        </Panel>
        <Panel title="Journal des déploiements" meta={INFRA.timezone}>
          <ol className="demo-log">
            {INFRA.deployments.map((d) => (
              <li key={d.id}>
                <span className="demo-log-head">
                  <strong>
                    {d.service} · <span className="demo-mono">{d.version}</span>
                  </strong>
                  <time dateTime={d.at}>{time.format(new Date(d.at))}</time>
                </span>
                {d.summary}
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </>
  );
}
