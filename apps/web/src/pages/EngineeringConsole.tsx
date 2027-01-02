import type { Me } from "@trigenys/studio-contracts";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { ADRS, EVIDENCE, INFRA, type Adr, type ServiceHealth } from "../api/demo";
import { useRoadmaps } from "../api/queries";
import { BrandLogo } from "../components/BrandLogo";
import { DemoBadge, KpiGrid, UrlTabs, formatDay, orMissing } from "../components/DemoKit";
import { LatencyChart } from "../components/LatencyChart";
import { getPermissions } from "../components/shell/nav-config";
import { DataTable, PageHeader, Panel, StatusBadge, TreeView, type BadgeTone, type DataColumn, type TreeNode } from "../components/ui";
import { DeliverablesTable } from "./Deliverables";
import { EngineeringTickets, toTickets } from "./EngineeringTickets";

// Screens 04 (engineering console; tickets and deliverables have their own files), 27 (evidence
// explorer) and 13 (infrastructure). Screen 20 (R&D) is in Rnd.tsx.

const ADR_STATUS: Record<Adr["status"], { label: string; tone: BadgeTone }> = {
  accepted: { label: "Accepté", tone: "success" },
  proposed: { label: "Proposé", tone: "warn" },
  superseded: { label: "Remplacé", tone: "neutral" },
};
const ADR_COLUMNS: readonly DataColumn<Adr>[] = [
  { id: "id", header: "Référence", sortValue: (a) => a.id, render: (a) => <span className="demo-mono">{a.id}</span> },
  { id: "title", header: "Décision", sortValue: (a) => a.title, render: (a) => a.title },
  { id: "product", header: "Produit", sortValue: (a) => a.product, render: (a) => a.product },
  { id: "date", header: "Actée le", sortValue: (a) => a.decidedAt ?? "", render: (a) => orMissing(formatDay(a.decidedAt)) },
  { id: "status", header: "Statut", render: (a) => <StatusBadge tone={ADR_STATUS[a.status].tone}>{ADR_STATUS[a.status].label}</StatusBadge> },
];

export function EngineeringConsolePage({ me }: { me: Me }) {
  const [params] = useSearchParams();
  const tab = params.get("tab");
  const permitted = getPermissions(me).roadmapAdmin;
  const roadmaps = useRoadmaps(me.userId, permitted);
  // Tickets and deliverables read the API; the ADR register is still demonstration data.
  return (
    <>
      <PageHeader
        meta={
          tab === "adr" ? (
            <DemoBadge />
          ) : tab !== "deliverables" && permitted ? (
            <StatusBadge>
              <BrandLogo brand="github" size={14} />
              GitHub · lecture seule
            </StatusBadge>
          ) : undefined
        }
        title="Console d'ingénierie"
        lede="Tickets en cours, décisions d'architecture et preuves de réalisation."
      />
      <UrlTabs
        ariaLabel="Vues d'ingénierie"
        tabs={[
          { id: "issues", label: "Tickets & qualification", badge: roadmaps.data ? toTickets(roadmaps.data).length : undefined, content: <EngineeringTickets me={me} /> },
          {
            id: "adr",
            label: "Registre ADR",
            badge: ADRS.length,
            content: <DataTable ariaLabel="Registre des décisions d'architecture" columns={ADR_COLUMNS} rows={ADRS} rowKey={(a) => a.id} stackable />,
          },
          {
            id: "deliverables",
            label: "Livrables",
            content: <DeliverablesTable />,
          },
        ]}
      />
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
