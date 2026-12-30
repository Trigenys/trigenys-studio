import type { Me } from "@trigenys/studio-contracts";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { type Deliverable, refusalText, useDeliverable, useDeliverables, useRefreshDeliverableCi, useRequestChanges, useValidateDeliverable } from "../api/deliverables";
import { useProductName } from "../api/queries";
import { formatDay } from "../components/DemoKit";
import { type BadgeTone, type DataColumn, DataTable, EmptyState, ErrorState, KeyValueList, PageHeader, Panel, SkeletonStack, StatusBadge } from "../components/ui";
import { canReview } from "../views";

// Screen 25 (deliverable) and the deliverables tab of screen 04, on the /deliverables routes.

const CONSOLE = "/engineering?tab=deliverables";
const STATUS: Record<Deliverable["status"], { label: string; tone: BadgeTone }> = {
  in_review: { label: "En revue", tone: "warn" },
  accepted: { label: "Accepté", tone: "success" },
  rejected: { label: "Corrections demandées", tone: "danger" },
};
// `pending` is also the state of a CI nobody has read yet: it never claims a run is in progress.
const CI: Record<Deliverable["pullRequests"][number]["ci"], { label: string; tone: "success" | "warn" | "danger" }> = {
  success: { label: "CI verte", tone: "success" },
  failure: { label: "CI en échec", tone: "danger" },
  pending: { label: "CI non vérifiée", tone: "warn" },
};
const OUTCOME: Record<Deliverable["validations"][number]["outcome"], { label: string; tone: "success" | "warn" | "danger" }> = {
  approved: { label: "Approuvé", tone: "success" },
  rejected: { label: "Corrections demandées", tone: "danger" },
  pending: { label: "En attente", tone: "warn" },
};
const metCount = (d: Deliverable) => d.criteria.filter((c) => c.met).length;

export function DeliverablesTable() {
  const list = useDeliverables();
  const productName = useProductName();
  const rows = useMemo(() => (list.data?.pages ?? []).flat(), [list.data]);
  const columns: readonly DataColumn<Deliverable>[] = [
    { id: "title", header: "Livrable", sortValue: (d) => d.title, render: (d) => <Link to={`/deliverables/${d.id}`}>{d.title}</Link> },
    { id: "product", header: "Produit", sortValue: (d) => productName(d.productId), render: (d) => productName(d.productId) },
    { id: "criteria", header: "Critères remplis", numeric: true, sortValue: metCount, render: (d) => `${metCount(d)}/${d.criteria.length}` },
    { id: "created", header: "Déclaré le", sortValue: (d) => d.createdAt, render: (d) => formatDay(d.createdAt) },
    { id: "status", header: "Statut", render: (d) => <StatusBadge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</StatusBadge> },
  ];
  if (list.isPending) return <SkeletonStack rows={4} label="Chargement des livrables" />;
  if (list.isError && rows.length === 0) return <ErrorState error={list.error} retry={() => void list.refetch()} />;
  if (rows.length === 0) return <EmptyState title="Aucun livrable" description="Les livrables déclarés sur vos produits apparaîtront ici." />;
  return (
    <>
      <DataTable ariaLabel="Livrables" columns={columns} rows={rows} rowKey={(d) => d.id} stackable />
      {list.isFetchNextPageError ? <ErrorState error={list.error} /> : null}
      {list.hasNextPage ? (
        <button type="button" className="btn btn-sm dec-more" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage ? "Chargement…" : "Afficher les livrables plus anciens"}
        </button>
      ) : null}
    </>
  );
}

const SHOWN = 5;

/** Briefing panel: the latest deliverables waiting for a decision. */
export function DeliverablesToReview() {
  const list = useDeliverables("in_review");
  const rows = (list.data?.pages ?? []).flat();
  return (
    <Panel title="Livrables à valider" flush action={<Link to={CONSOLE}>Console</Link>}>
      {list.isPending ? (
        <SkeletonStack rows={2} label="Chargement des livrables" />
      ) : list.isError ? (
        <ErrorState error={list.error} retry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <p className="muted cc-note">Aucun livrable en revue.</p>
      ) : (
        <>
          <KeyValueList
            label="Livrables en revue"
            items={rows.slice(0, SHOWN).map((d) => ({
              label: d.title,
              value: `${metCount(d)}/${d.criteria.length} critères`,
              to: `/deliverables/${d.id}`,
              tone: d.ready ? "success" : "warn",
            }))}
          />
          {rows.length > SHOWN ? <p className="muted cc-note">Les {SHOWN} plus récents. La suite est dans la console.</p> : null}
        </>
      )}
    </Panel>
  );
}

function lockReason(d: Deliverable, reviewer: boolean): string | null {
  if (d.status === "accepted") return "Livrable accepté : ses preuves sont en lecture seule.";
  if (d.status === "rejected") return "Corrections demandées : le livrable repassera en revue quand ses preuves auront été mises à jour.";
  if (!reviewer) return "La décision revient à un relecteur ou à un administrateur du produit.";
  if (d.ready) return null;
  const unverified = d.pullRequests.filter((p) => p.ci !== "success").length;
  return `Validation verrouillée : ${metCount(d)}/${d.criteria.length} critères remplis, ${unverified} PR sans CI verte.`;
}

function DecisionForm({ d }: { d: Deliverable }) {
  const validate = useValidateDeliverable(d.id);
  const changes = useRequestChanges(d.id);
  const pending = d.validations.filter((v) => v.outcome === "pending").map((v) => v.step);
  const [chosen, setChosen] = useState("");
  const [comment, setComment] = useState("");
  const step = pending.includes(chosen) ? chosen : pending[0];
  if (!step) return null;
  const text = comment.trim();
  const busy = validate.isPending || changes.isPending;
  const refused = validate.error ?? changes.error;
  const clear = { onSuccess: () => setComment("") };
  // Each command clears the other's refusal, so only the latest one is shown.
  const approve = () => {
    changes.reset();
    validate.mutate({ version: d.version, decision: "approved", step, comment: text || undefined }, clear);
  };
  const requestChanges = () => {
    validate.reset();
    changes.mutate({ version: d.version, step, comment: text }, clear);
  };
  return (
    <Panel title="Décision">
      <form className="stack" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="deliverable-step">Étape</label>
        <select id="deliverable-step" value={step} onChange={(e) => setChosen(e.target.value)} disabled={busy}>
          {pending.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <label htmlFor="deliverable-comment">Commentaire (obligatoire pour demander des corrections)</label>
        <textarea id="deliverable-comment" rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} disabled={busy} />
        {refused ? (
          <p className="demo-notice" role="alert">
            {refusalText(refused)}
          </p>
        ) : null}
        <div className="actions">
          <button type="button" className="btn btn-primary" disabled={!d.ready || busy} aria-describedby={d.ready ? undefined : "deliverable-lock"} onClick={approve}>
            Valider l'étape
          </button>
          <button type="button" className="btn" disabled={!text || busy} onClick={requestChanges}>
            Demander des corrections
          </button>
        </div>
      </form>
    </Panel>
  );
}

/** Pull requests and their CI, read again on demand; an accepted deliverable keeps its evidence as it was. */
function PullRequestsPanel({ d }: { d: Deliverable }) {
  const refresh = useRefreshDeliverableCi(d.id);
  const unverified = d.pullRequests.filter((p) => p.ci === "pending").length;
  const readable = d.pullRequests.length > 0 && d.status !== "accepted";
  return (
    <Panel
      title="Pull requests & preuves CI"
      meta={d.pullRequests.length}
      action={
        readable ? (
          <button type="button" className="btn btn-sm" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
            {refresh.isPending ? "Lecture…" : "Relire la CI"}
          </button>
        ) : undefined
      }
    >
      {d.pullRequests.length === 0 ? (
        <p className="muted">Aucune pull request rattachée.</p>
      ) : (
        <KeyValueList
          items={d.pullRequests.map((p) => ({
            label: (
              <>
                <a className="demo-mono" href={`https://github.com/${p.repository}/pull/${p.number}`} target="_blank" rel="noreferrer">
                  {p.repository}#{p.number}
                </a>{" "}
                {p.title}
              </>
            ),
            value: CI[p.ci].label,
            tone: CI[p.ci].tone,
          }))}
        />
      )}
      {readable ? (
        <p className="muted" role="status">
          {refresh.isSuccess
            ? unverified > 0
              ? `CI relue : ${unverified} PR encore en cours ou impossible à vérifier.`
              : "CI relue : l'état affiché est à jour."
            : null}
        </p>
      ) : null}
      {refresh.isError ? (
        <p className="demo-notice" role="alert">
          La CI n'a pas pu être relue : {refresh.error.message}
        </p>
      ) : null}
    </Panel>
  );
}

export function DeliverablePage({ me }: { me: Me }) {
  const { id = "" } = useParams();
  const query = useDeliverable(id);
  const productName = useProductName();
  if (query.isPending) return <SkeletonStack rows={6} label="Chargement du livrable" />;
  if (query.isError && !query.data) {
    // 400: the reference is not even a valid identifier.
    if (query.error.status === 404 || query.error.status === 400)
      return <EmptyState title="Livrable introuvable" description="Vérifiez la référence du livrable." action={<Link to={CONSOLE}>Retour à la console</Link>} />;
    return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  }
  const d = query.data;
  const reviewer = canReview(me, d.productId);
  const lock = lockReason(d, reviewer);
  return (
    <>
      <PageHeader
        meta={
          <>
            <Link to={CONSOLE}>Console d'ingénierie</Link> · {productName(d.productId)} · révision {d.version}
          </>
        }
        title={d.title}
        lede={<StatusBadge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</StatusBadge>}
      />
      {/* Proof of done: approval stays locked until every criterion is proven and every PR is green. */}
      <p id="deliverable-lock" className="demo-notice" role="status" data-tone={d.status === "accepted" || !lock ? "success" : undefined}>
        {lock ?? (d.pullRequests.length > 0
          ? "Tous les critères sont remplis et la CI est verte : le livrable peut être validé."
          : "Tous les critères sont remplis, sans pull request rattachée : le livrable peut être validé.")}
      </p>
      <div className="demo-two" data-wide-first>
        <div className="demo-stack">
          <Panel title="Critères d'acceptation" meta={`${metCount(d)}/${d.criteria.length}`}>
            <ul className="demo-checks">
              {d.criteria.map((c, i) => (
                <li key={i} data-met={c.met || undefined}>
                  <StatusBadge tone={c.met ? "success" : "warn"}>{c.met ? "Rempli" : "À prouver"}</StatusBadge>
                  <span>
                    {c.label}
                    <span className="demo-sub">{c.proof ?? "Aucune preuve rattachée"}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
          <PullRequestsPanel key={d.id} d={d} />
        </div>
        <div className="demo-stack">
          {d.status === "in_review" && reviewer ? <DecisionForm d={d} /> : null}
          <Panel title="Métadonnées">
            <KeyValueList
              items={[
                { label: "Version", value: d.metadata.version },
                { label: "Commit", value: d.metadata.commit ? <span className="demo-mono">{d.metadata.commit.slice(0, 7)}</span> : null },
                { label: "Scénarios E2E", value: d.metadata.e2eScenarios },
                { label: "Latence p95 mesurée", value: d.metadata.p95LatencyMs == null ? null : `${d.metadata.p95LatencyMs} ms` },
                { label: "Mis à jour le", value: formatDay(d.updatedAt) },
              ]}
            />
          </Panel>
          <Panel title="Journal de validation">
            <KeyValueList
              items={d.validations.map((v) => ({
                label: (
                  <>
                    {v.step}
                    {v.outcome === "pending" ? null : (
                      <span className="demo-sub">
                        {v.by?.name || "Auteur inconnu"}, {formatDay(v.at) ?? "date non renseignée"}
                        {v.comment ? ` · « ${v.comment} »` : ""}
                      </span>
                    )}
                  </>
                ),
                value: OUTCOME[v.outcome].label,
                tone: OUTCOME[v.outcome].tone,
              }))}
            />
          </Panel>
        </div>
      </div>
    </>
  );
}
