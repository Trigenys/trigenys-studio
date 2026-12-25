import { Link, useParams } from "react-router";
import { CRM_STAGES, FINANCE, OPPORTUNITIES, TENDERS, formatXaf, type Opportunity, type ProductMargin, type Tender } from "../api/demo";
import { DemoBadge, KpiGrid, UrlTabs, formatDay, orMissing } from "../components/DemoKit";
import { DataTable, EmptyState, KeyValueList, PageHeader, Panel, StatusBadge, type BadgeTone, type DataColumn } from "../components/ui";

// Screens 16 (CRM & pipeline), 22 (opportunity detail) and 17 (finance), on demonstration data.

const STAGE_LABEL = Object.fromEntries(CRM_STAGES.map((s) => [s.id, s.label])) as Record<Opportunity["stage"], string>;
const QUOTE_STATUS: Record<Opportunity["quotes"][number]["status"], { label: string; tone: BadgeTone }> = {
  draft: { label: "Brouillon", tone: "neutral" },
  sent: { label: "Envoyé", tone: "accent" },
  signed: { label: "Signé", tone: "success" },
};
const TENDER_STATUS: Record<Tender["status"], { label: string; tone: BadgeTone }> = {
  watching: { label: "En veille", tone: "neutral" },
  preparing: { label: "Réponse en préparation", tone: "warn" },
  submitted: { label: "Offre déposée", tone: "success" },
};

const sum = (amounts: readonly (number | null)[]) => amounts.reduce<number>((total, a) => total + (a ?? 0), 0);

function Pipeline() {
  return (
    <div className="crm-board">
      {CRM_STAGES.map((stage) => {
        const cards = OPPORTUNITIES.filter((o) => o.stage === stage.id);
        const known = cards.filter((o) => o.amountXaf != null);
        return (
          <section key={stage.id} className="crm-col" aria-label={stage.label}>
            <header className="crm-col-head">
              <h2>{stage.label}</h2>
              <span className="crm-col-count">{cards.length}</span>
            </header>
            <p className="crm-col-total">{known.length ? formatXaf(sum(known.map((o) => o.amountXaf))) : "Montant non renseigné"}</p>
            <ul className="crm-cards">
              {cards.map((o) => (
                <li key={o.id}>
                  <Link className="crm-card" to={`/crm/${o.id}`}>
                    <span className="crm-card-meta">
                      {o.product}
                      {o.reference ? ` · ${o.reference}` : ""}
                    </span>
                    <strong className="crm-card-title">{o.account}</strong>
                    <span className="crm-card-foot">
                      <span>{orMissing(formatXaf(o.amountXaf))}</span>
                      <span>{o.owner.name}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const TENDER_COLUMNS: readonly DataColumn<Tender>[] = [
  { id: "id", header: "Référence", sortValue: (t) => t.id, render: (t) => <span className="demo-mono">{t.id}</span> },
  { id: "title", header: "Objet", sortValue: (t) => t.title, render: (t) => t.title },
  { id: "buyer", header: "Acheteur", sortValue: (t) => t.buyer, render: (t) => t.buyer },
  { id: "deadline", header: "Date limite", sortValue: (t) => t.deadline, render: (t) => formatDay(t.deadline) },
  { id: "amount", header: "Montant estimé", numeric: true, sortValue: (t) => t.amountXaf ?? -1, render: (t) => orMissing(formatXaf(t.amountXaf)) },
  { id: "status", header: "Statut", render: (t) => <StatusBadge tone={TENDER_STATUS[t.status].tone}>{TENDER_STATUS[t.status].label}</StatusBadge> },
];

type QuoteRow = Opportunity["quotes"][number] & { account: string; opportunityId: string };
const QUOTE_COLUMNS: readonly DataColumn<QuoteRow>[] = [
  { id: "id", header: "Référence", sortValue: (q) => q.id, render: (q) => <span className="demo-mono">{q.id}</span> },
  { id: "label", header: "Objet", render: (q) => q.label },
  { id: "account", header: "Compte", sortValue: (q) => q.account, render: (q) => <Link to={`/crm/${q.opportunityId}`}>{q.account}</Link> },
  { id: "amount", header: "Montant", numeric: true, sortValue: (q) => q.amountXaf, render: (q) => formatXaf(q.amountXaf) },
  { id: "status", header: "Statut", render: (q) => <StatusBadge tone={QUOTE_STATUS[q.status].tone}>{QUOTE_STATUS[q.status].label}</StatusBadge> },
];

export function CrmPage() {
  const quotes: QuoteRow[] = OPPORTUNITIES.flatMap((o) => o.quotes.map((q) => ({ ...q, account: o.account, opportunityId: o.id })));
  return (
    <>
      <PageHeader meta={<DemoBadge />} title="Pipeline commercial" lede="Opportunités, appels d'offres et devis en FCFA (XAF)." />
      <UrlTabs
        ariaLabel="Vues commerciales"
        tabs={[
          { id: "pipeline", label: "Pipeline", badge: OPPORTUNITIES.length, content: <Pipeline /> },
          {
            id: "tenders",
            label: "Appels d'offres",
            badge: TENDERS.length,
            content: <DataTable ariaLabel="Appels d'offres" columns={TENDER_COLUMNS} rows={TENDERS} rowKey={(t) => t.id} stackable />,
          },
          {
            id: "quotes",
            label: "Devis & contrats",
            badge: quotes.length,
            content: <DataTable ariaLabel="Devis et contrats" columns={QUOTE_COLUMNS} rows={quotes} rowKey={(q) => q.id} stackable />,
          },
        ]}
      />
    </>
  );
}

export function OpportunityPage() {
  const { id } = useParams();
  const o = OPPORTUNITIES.find((x) => x.id === id);
  if (!o)
    return (
      <EmptyState title="Opportunité introuvable" description="Elle a peut-être été retirée du pipeline." action={<Link to="/crm">Retour au pipeline</Link>} />
    );
  return (
    <>
      <PageHeader
        meta={
          <>
            <Link to="/crm">Pipeline commercial</Link> · {o.product} <DemoBadge />
          </>
        }
        title={o.account}
        lede={o.summary}
      />
      <KpiGrid
        label="Indicateurs de l'opportunité"
        items={[
          { label: "Montant", value: formatXaf(o.amountXaf) },
          { label: "Probabilité", value: o.probabilityPct == null ? null : `${o.probabilityPct} %` },
          { label: "Phase", value: STAGE_LABEL[o.stage] },
          { label: "Sync portail marchés", value: null },
        ]}
      />
      <UrlTabs
        ariaLabel="Détail de l'opportunité"
        tabs={[
          {
            id: "summary",
            label: "Synthèse",
            content: (
              <Panel title="Fiche">
                <KeyValueList
                  items={[
                    { label: "Compte", value: o.account },
                    { label: "Produit", value: o.product },
                    { label: "Responsable", value: o.owner.name },
                    { label: "Référence", value: o.reference },
                    {
                      label: "Montant pondéré",
                      value: o.amountXaf != null && o.probabilityPct != null ? formatXaf(Math.round((o.amountXaf * o.probabilityPct) / 100)) : null,
                    },
                  ]}
                />
              </Panel>
            ),
          },
          {
            id: "quotes",
            label: "Devis & Flux",
            badge: o.quotes.length,
            content: o.quotes.length ? (
              <DataTable
                ariaLabel="Devis de l'opportunité"
                columns={QUOTE_COLUMNS.filter((c) => c.id !== "account")}
                rows={o.quotes.map((q) => ({ ...q, account: o.account, opportunityId: o.id }))}
                rowKey={(q) => q.id}
                stackable
              />
            ) : (
              <EmptyState title="Aucun devis" description="Les devis émis pour ce compte apparaîtront ici." />
            ),
          },
          {
            id: "risks",
            label: "Pièces & Risques",
            badge: o.documents.length + o.risks.length,
            content: (
              <div className="demo-two">
                <Panel title="Pièces du dossier" meta={`${o.documents.filter((d) => d.received).length}/${o.documents.length}`}>
                  {o.documents.length ? (
                    <KeyValueList
                      items={o.documents.map((d) => ({ label: d.name, value: d.received ? "Reçue" : "Manquante", tone: d.received ? "success" : "warn" }))}
                    />
                  ) : (
                    <p className="muted">Aucune pièce demandée.</p>
                  )}
                </Panel>
                <Panel title="Risques" meta={o.risks.length}>
                  {o.risks.length ? (
                    <ul className="demo-list">
                      {o.risks.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">Aucun risque identifié.</p>
                  )}
                </Panel>
              </div>
            ),
          },
        ]}
      />
    </>
  );
}

const MARGIN_COLUMNS: readonly DataColumn<ProductMargin>[] = [
  { id: "product", header: "Produit", sortValue: (p) => p.product, render: (p) => <strong>{p.product}</strong> },
  {
    id: "revenue",
    header: "Revenu",
    numeric: true,
    sortValue: (p) => p.revenueXaf ?? -1,
    render: (p) => (p.revenueXaf != null ? `${formatXaf(p.revenueXaf)}${p.revenueNote ? ` (${p.revenueNote})` : ""}` : orMissing(p.revenueNote)),
  },
  { id: "infra", header: "Coût infra", numeric: true, render: (p) => orMissing(formatXaf(p.infraCostXaf)) },
  { id: "owner", header: "Responsable", render: (p) => p.owner.name },
];

export function FinancePage() {
  return (
    <>
      <PageHeader meta={<DemoBadge />} title="Finance & Trigenys Flux" lede="Revenus, dépenses et marges en FCFA (XAF)." />
      {FINANCE.connector.connected ? null : (
        <p className="demo-notice" role="status">
          <strong>Connecteur {FINANCE.connector.name} non raccordé.</strong> Les factures, dépenses et budgets s'afficheront ici dès la synchronisation ; en
          attendant, seule la donnée connue du pipeline commercial est montrée.
        </p>
      )}
      <KpiGrid
        label="Indicateurs financiers"
        items={[
          { label: "Pipeline commercial", value: formatXaf(FINANCE.pipelineXaf), sub: FINANCE.pipelineNote },
          { label: "Revenus encaissés", value: formatXaf(FINANCE.revenueXaf), sub: "Source : Trigenys Flux" },
          { label: "Dépenses & budgets", value: formatXaf(FINANCE.expensesXaf), sub: "Source : Trigenys Flux" },
          { label: "Coûts infra & abonnements", value: formatXaf(FINANCE.infraCostXaf), sub: "Hébergement & API IA" },
        ]}
      />
      <div className="demo-two" data-wide-first>
        <Panel title="Rentabilité par produit" meta="FCFA (XAF)" flush>
          <DataTable ariaLabel="Rentabilité par produit" columns={MARGIN_COLUMNS} rows={FINANCE.products} rowKey={(p) => p.product} stackable />
        </Panel>
        <Panel title="Abonnements & coûts d'infrastructure" meta="Mensuel">
          <KeyValueList
            items={FINANCE.subscriptions.map((s) => ({
              label: (
                <>
                  {s.label}
                  <span className="demo-sub">{s.detail}</span>
                </>
              ),
              value: formatXaf(s.monthlyXaf),
            }))}
          />
        </Panel>
      </div>
    </>
  );
}
