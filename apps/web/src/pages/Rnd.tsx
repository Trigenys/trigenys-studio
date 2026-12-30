import type { Me } from "@trigenys/studio-contracts";
import { useMemo, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { formatXaf } from "../api/demo";
import { useProductName } from "../api/queries";
import { type RndDossier, STAGE_LABEL, STAGE_ORDER, useRndDossier, useRndDossiers } from "../api/rnd";
import { formatDay, orMissing, UrlTabs } from "../components/DemoKit";
import { RndDossierDialog } from "../components/RndDossierDialog";
import { getPermissions } from "../components/shell/nav-config";
import { StageSteps } from "../components/StageSteps";
import { type BadgeTone, type DataColumn, DataTable, EmptyState, ErrorState, KeyValueList, PageHeader, Panel, SkeletonStack, StatusBadge } from "../components/ui";

// Screen 20 (R&D dossiers) and the dossier page, on the /rnd/dossiers routes.

const STAGE_TONE: Record<RndDossier["stage"], BadgeTone> = { exploration: "neutral", prototype: "accent", transfer: "success" };
const STAGES = STAGE_ORDER.map((id) => ({ id, label: STAGE_LABEL[id] }));

type BenchRow = { key: string; dossierId: string; dossier: string; label: string; result: string | null };
const BENCH_COLUMNS: readonly DataColumn<BenchRow>[] = [
  { id: "dossier", header: "Dossier", sortValue: (b) => b.dossier, render: (b) => <Link to={`/rnd/${b.dossierId}`}>{b.dossier}</Link> },
  { id: "label", header: "Mesure", render: (b) => b.label },
  { id: "result", header: "Résultat", render: (b) => orMissing(b.result) },
];

function Board() {
  const list = useRndDossiers();
  const productName = useProductName();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const dossiers = useMemo(() => (list.data?.pages ?? []).flat(), [list.data]);
  const benchmarks: BenchRow[] = dossiers.flatMap((d) => d.benchmarks.map((b, i) => ({ key: `${d.id}:${i}`, dossierId: d.id, dossier: d.title, ...b })));
  const older = (
    <>
      {list.isFetchNextPageError ? <ErrorState error={list.error} /> : null}
      {list.hasNextPage ? (
        <button type="button" className="btn btn-sm dec-more" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage ? "Chargement…" : "Afficher les dossiers plus anciens"}
        </button>
      ) : null}
    </>
  );
  return (
    <>
      <PageHeader
        title="Dossiers R&D"
        lede="Recherche appliquée reliée aux produits qu'elle doit servir."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            Nouveau dossier
          </button>
        }
      />
      {list.isPending ? (
        <SkeletonStack rows={4} label="Chargement des dossiers R&D" />
      ) : list.isError && dossiers.length === 0 ? (
        <ErrorState error={list.error} retry={() => void list.refetch()} />
      ) : dossiers.length === 0 ? (
        <EmptyState title="Aucun dossier R&D" description="Les dossiers ouverts apparaîtront ici." />
      ) : (
        <UrlTabs
          ariaLabel="Vues R&D"
          tabs={[
            {
              id: "dossiers",
              label: "Dossiers",
              badge: dossiers.length,
              content: (
                <>
                  <ul className="rnd-grid">
                    {dossiers.map((d) => (
                      <li key={d.id} className="rnd-card">
                        <span className="rnd-card-head">
                          <StatusBadge tone={STAGE_TONE[d.stage]}>{STAGE_LABEL[d.stage]}</StatusBadge>
                          <span className="muted">Mis à jour le {formatDay(d.updatedAt)}</span>
                        </span>
                        <h2>
                          <Link to={`/rnd/${d.id}`}>{d.title}</Link>
                        </h2>
                        <p>{d.summary}</p>
                        <KeyValueList
                          items={[
                            { label: "Périmètre", value: d.scope.map(productName).join(" · ") },
                            { label: "Responsable", value: d.ownerName },
                            { label: "Budget R&D", value: formatXaf(d.budgetXaf) },
                          ]}
                        />
                      </li>
                    ))}
                  </ul>
                  {older}
                </>
              ),
            },
            {
              id: "benchmarks",
              label: "Preuves & Benchmarks",
              badge: benchmarks.length,
              content: (
                <>
                  {benchmarks.length ? (
                    <DataTable ariaLabel="Preuves et benchmarks" columns={BENCH_COLUMNS} rows={benchmarks} rowKey={(b) => b.key} stackable />
                  ) : (
                    <EmptyState title="Aucune mesure" description="Les benchmarks saisis sur les dossiers apparaîtront ici." />
                  )}
                  {older}
                </>
              ),
            },
          ]}
        />
      )}
      {creating ? (
        <RndDossierDialog onClose={() => setCreating(false)} onDone={(d) => void navigate(`/rnd/${d.id}`, { state: { notice: "Dossier créé." } })} />
      ) : null}
    </>
  );
}

// Stored links are https only; anything else is shown as text.
const decision = (d: RndDossier["architectureDecision"]) =>
  d?.url?.startsWith("https://") ? (
    <a href={d.url} target="_blank" rel="noreferrer">
      {d.reference}
    </a>
  ) : (
    d?.reference
  );

function Dossier() {
  const { id = "" } = useParams();
  const query = useRndDossier(id);
  const productName = useProductName();
  const [editing, setEditing] = useState(false);
  // A dossier that was just opened arrives with its confirmation.
  const arrival = (useLocation().state as { notice?: string } | null)?.notice ?? "";
  const [notice, setNotice] = useState(arrival);
  const d = query.data;

  if (!d) {
    if (query.isPending) return <SkeletonStack rows={4} label="Chargement du dossier" />;
    // 400: the address does not hold an identifier.
    if (query.error && query.error.status !== 404 && query.error.status !== 400) return <ErrorState error={query.error} retry={() => void query.refetch()} />;
    return <EmptyState title="Dossier introuvable" description="Vérifiez la référence du dossier." action={<Link to="/rnd">Retour aux dossiers R&D</Link>} />;
  }
  return (
    <>
      <PageHeader
        meta={<Link to="/rnd">Dossiers R&D</Link>}
        title={d.title}
        lede={d.summary}
        actions={
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            Modifier le dossier
          </button>
        }
      />
      <p role="status" className="muted">
        {notice}
      </p>
      <StageSteps label="Avancement du dossier" stages={STAGES} current={d.stage} />
      <div className="demo-two" data-wide-first>
        <div className="stack">
          <Panel title="Critère de réussite">{d.successCriterion ? <p className="rnd-criterion">{d.successCriterion}</p> : <p className="muted">Aucun critère saisi.</p>}</Panel>
          <Panel title="Preuves & benchmarks" meta={d.benchmarks.length}>
            {d.benchmarks.length ? (
              <KeyValueList items={d.benchmarks.map((b) => ({ label: b.label, value: b.result }))} />
            ) : (
              <p className="muted">Aucune mesure saisie.</p>
            )}
          </Panel>
        </div>
        <Panel title="Fiche">
          <KeyValueList
            items={[
              { label: "Périmètre", value: d.scope.map(productName).join(" · ") },
              { label: "Responsable", value: d.ownerName },
              { label: "Budget R&D", value: formatXaf(d.budgetXaf) },
              { label: "Décision d'architecture", value: decision(d.architectureDecision) },
              { label: "Ouvert le", value: formatDay(d.createdAt) },
              { label: "Mis à jour le", value: formatDay(d.updatedAt) },
            ]}
          />
        </Panel>
      </div>
      {editing ? (
        <RndDossierDialog
          dossier={d}
          onClose={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            setNotice("Dossier enregistré.");
          }}
        />
      ) : null}
    </>
  );
}

export function RndPage({ me }: { me: Me }) {
  return getPermissions(me).roadmapAdmin ? <Board /> : <Navigate to="/today" replace />;
}

export function RndDossierPage({ me }: { me: Me }) {
  return getPermissions(me).roadmapAdmin ? <Dossier /> : <Navigate to="/today" replace />;
}
