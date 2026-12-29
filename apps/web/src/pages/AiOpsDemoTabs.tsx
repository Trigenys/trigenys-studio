import { BrandLogo } from "../components/BrandLogo";
import { AI_AGENTS, AI_GUARDRAILS, AI_PLAYBOOKS, formatXaf, type AiAgent, type AiPlaybook } from "../api/demo";
import { DemoBadge, KpiGrid, formatDay, orMissing } from "../components/DemoKit";
import { DataTable, Panel, StatusBadge, type BadgeTone, type DataColumn } from "../components/ui";

// Screen 10 tabs « Agents & règles » and « Playbooks & garde-fous ». Static
// demonstration data: the backend exposes no supervised agent yet.

const AGENT_STATUS: Record<AiAgent["status"], { label: string; tone: BadgeTone }> = {
  active: { label: "Actif", tone: "success" },
  paused: { label: "En pause", tone: "warn" },
  planned: { label: "Planifié", tone: "neutral" },
};
const stamp = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function AgentsTab() {
  return (
    <>
      <p className="demo-foot demo-tab-note">
        <DemoBadge /> Chaque agent a un superviseur humain et une règle qu'il ne peut pas contourner.
      </p>
      <ul className="rnd-grid" aria-label="Agents supervisés">
        {AI_AGENTS.map((a) => (
          <li key={a.id} className="rnd-card">
            <span className="rnd-card-head">
              <span>Superviseur : {a.supervisor.name}</span>
              <StatusBadge tone={AGENT_STATUS[a.status].tone}>{AGENT_STATUS[a.status].label}</StatusBadge>
            </span>
            <h2>{a.name}</h2>
            <p>{a.mission}</p>
            <p>
              <strong>Règle :</strong> {a.rule}
            </p>
            <p>Dernière exécution : {a.lastRunAt ? stamp.format(new Date(a.lastRunAt)) : orMissing(null)}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

const PLAYBOOK_COLUMNS: DataColumn<AiPlaybook>[] = [
  { id: "id", header: "Réf.", render: (p) => <span className="demo-mono">{p.id}</span> },
  { id: "title", header: "Playbook", sortValue: (p) => p.title, render: (p) => <strong>{p.brand ? <BrandLogo brand={p.brand} size={16} /> : null}{p.title}</strong> },
  { id: "agent", header: "Agent", sortValue: (p) => p.agent, render: (p) => p.agent },
  { id: "version", header: "Version", render: (p) => <span className="demo-mono">{p.version}</span> },
  { id: "updated", header: "Mis à jour", sortValue: (p) => p.updatedAt ?? "", render: (p) => orMissing(formatDay(p.updatedAt)) },
];

export function GuardrailsTab() {
  return (
    <>
      <p className="demo-foot demo-tab-note">
        <DemoBadge />
      </p>
      <KpiGrid
        label="Coûts de l'assistant"
        items={[
          { label: "Budget mensuel", value: formatXaf(AI_GUARDRAILS.monthlyBudgetXaf), sub: "Plafond à définir" },
          { label: "Coût du mois", value: formatXaf(AI_GUARDRAILS.monthToDateCostXaf), sub: "Tarifs des modèles non raccordés" },
        ]}
      />
      <div className="demo-two" data-wide-first>
        <Panel title="Prompts & playbooks" meta={AI_PLAYBOOKS.length} flush>
          <DataTable ariaLabel="Playbooks" columns={PLAYBOOK_COLUMNS} rows={AI_PLAYBOOKS} rowKey={(p) => p.id} stackable />
        </Panel>
        <Panel title="Garde-fous" meta={`${AI_GUARDRAILS.rules.filter((r) => r.enforced).length}/${AI_GUARDRAILS.rules.length}`}>
          <ul className="demo-checks">
            {AI_GUARDRAILS.rules.map((r) => (
              <li key={r.label}>
                <StatusBadge tone={r.enforced ? "success" : "warn"}>{r.enforced ? "Appliqué" : "À mettre en place"}</StatusBadge>
                <span>{r.label}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
