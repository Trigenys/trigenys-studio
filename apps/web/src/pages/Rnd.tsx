import type { Me } from "@trigenys/studio-contracts";
import { useEffect, useMemo } from "react";
import { Link, Navigate, useParams } from "react-router";
import { formatXaf } from "../api/demo";
import { useProductName } from "../api/queries";
import { type RndDossier, useRndDossiers } from "../api/rnd";
import { formatDay, orMissing, UrlTabs } from "../components/DemoKit";
import { getPermissions } from "../components/shell/nav-config";
import { StageSteps } from "../components/StageSteps";
import { type BadgeTone, type DataColumn, DataTable, EmptyState, ErrorState, KeyValueList, PageHeader, Panel, SkeletonStack, StatusBadge } from "../components/ui";

// Screen 20 (R&D dossiers) and the dossier page, on the /rnd/dossiers routes.

const STAGE: Record<RndDossier["stage"], { label: string; tone: BadgeTone }> = {
  exploration: { label: "Exploration", tone: "neutral" },
  prototype: { label: "Prototype", tone: "accent" },
  transfer: { label: "Transfert produit", tone: "success" },
};
const STAGES = (["exploration", "prototype", "transfer"] as const).map((id) => ({ id, label: STAGE[id].label }));

type BenchRow = { key: string; dossierId: string; dossier: string; label: string; result: string | null };
const BENCH_COLUMNS: readonly DataColumn<BenchRow>[] = [
  { id: "dossier", header: "Dossier", sortValue: (b) => b.dossier, render: (b) => <Link to={`/rnd/${b.dossierId}`}>{b.dossier}</Link> },
  { id: "label", header: "Mesure", render: (b) => b.label },
  { id: "result", header: "Résultat", render: (b) => orMissing(b.result) },
];

function Board() {
  const list = useRndDossiers();
  const productName = useProductName();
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
      <PageHeader title="Dossiers R&D" lede="Recherche appliquée reliée aux produits qu'elle doit servir." />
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
                          <StatusBadge tone={STAGE[d.stage].tone}>{STAGE[d.stage].label}</StatusBadge>
                          <span className="muted">Mis à jour le {formatDay(d.updatedAt)}</span>
                        </span>
                        <h2>
                          <Link to={`/rnd/${d.id}`}>{d.title}</Link>
                        </h2>
                        <p>{d.summary}</p>
                        <KeyValueList
                          items={[
                            { label: "Périmètre", value: d.scope.map(productName).join(" · ") },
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
    </>
  );
}

function Dossier() {
  const { id } = useParams();
  const list = useRndDossiers();
  const productName = useProductName();
  const d = list.data?.pages.flat().find((x) => x.id === id);
  const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } = list;
  // No route reads one dossier: walk the pages of the list until it shows up.
  useEffect(() => {
    if (!d && hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage();
  }, [d, hasNextPage, isFetchingNextPage, isError, fetchNextPage]);

  if (!d) {
    if (list.isError) return <ErrorState error={list.error} retry={() => void (list.data ? list.fetchNextPage() : list.refetch())} />;
    if (list.isPending || hasNextPage) return <SkeletonStack rows={4} label="Chargement du dossier" />;
    return <EmptyState title="Dossier introuvable" description="Vérifiez la référence du dossier." action={<Link to="/rnd">Retour aux dossiers R&D</Link>} />;
  }
  return (
    <>
      <PageHeader meta={<Link to="/rnd">Dossiers R&D</Link>} title={d.title} lede={d.summary} />
      <StageSteps label="Avancement du dossier" stages={STAGES} current={d.stage} />
      <div className="demo-two" data-wide-first>
        <Panel title="Preuves & benchmarks" meta={d.benchmarks.length}>
          {d.benchmarks.length ? (
            <KeyValueList items={d.benchmarks.map((b) => ({ label: b.label, value: b.result }))} />
          ) : (
            <p className="muted">Aucune mesure saisie.</p>
          )}
        </Panel>
        <Panel title="Fiche">
          <KeyValueList
            items={[
              { label: "Périmètre", value: d.scope.map(productName).join(" · ") },
              { label: "Budget R&D", value: formatXaf(d.budgetXaf) },
              { label: "Ouvert le", value: formatDay(d.createdAt) },
              { label: "Mis à jour le", value: formatDay(d.updatedAt) },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}

export function RndPage({ me }: { me: Me }) {
  return getPermissions(me).roadmapAdmin ? <Board /> : <Navigate to="/today" replace />;
}

export function RndDossierPage({ me }: { me: Me }) {
  return getPermissions(me).roadmapAdmin ? <Dossier /> : <Navigate to="/today" replace />;
}
