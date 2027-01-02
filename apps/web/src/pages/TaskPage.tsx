import { BrandLogo } from "../components/BrandLogo";
import type { Me, Task } from "@trigenys/studio-contracts";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useAssigneeNames, useComments, useDecide, useProducts, useSources, useTask, useTransition, useTransitionHistory, useUpdateTask } from "../api/queries";
import { useApprovals } from "../api/v3-queries";
import { Assistant } from "../components/Assistant";
import { Comments } from "../components/Comments";
import { Dossier } from "../components/Dossier";
import { PublicationSection } from "../components/PublicationSection";
import { ErrorState, Loading } from "../components/States";
import { TaskEditForm } from "../components/TaskEditForm";
import { assigneeLabel, taskRef, typeLabel } from "../components/TaskList";
import { ContentPreviews } from "../components/ContentPreviews";
import { VersionForm, VersionHistory } from "../components/VersionEditor";
import { VisualsSection } from "../components/VisualsSection";
import { dateFmt } from "../components/dates";
import { Tabs } from "../components/ui";
import { FROZEN_STATES, NEXT_ACTION, STATE_LABELS, WORKFLOW_INDEX, WORKFLOW_STEPS, canReview, canWrite } from "../views";

// Editor workspace, after Stitch 07: a writing column organised in tabs
// (draft, sources, comments, versions, visuals and delivery) beside a context
// rail that keeps the next move, the four-eyes decision and the task facts in
// view whichever tab is open. Inactive tabs stay mounted so a working draft or
// a half-filled form is never lost when switching.

// Sending a task back deserves a reason; the other moves are self-explanatory.
const REASONED: ReadonlySet<Task["state"]> = new Set(["needs_fix", "failed"]);
// Editorial order, used to pick the move that takes the content forward.
const FORWARD: readonly Task["state"][] = ["qualifying", "preparing", "visuals", "reviewing", "awaiting_approval", "approved", "scheduled", "published", "measured"];
const BACKWARD: ReadonlySet<Task["state"]> = new Set(["needs_fix", "rejected", "failed"]);

const TAB_IDS = ["redaction", "sources", "commentaires", "versions", "diffusion"] as const;
type TabId = (typeof TAB_IDS)[number];
const isTab = (v: string | null): v is TabId => (TAB_IDS as readonly string[]).includes(v ?? "");

function primaryMove(state: Task["state"], allowed: readonly Task["state"][]) {
  const from = FORWARD.indexOf(state);
  return allowed.find((to) => !BACKWARD.has(to) && FORWARD.indexOf(to) > from) ?? null;
}

export function TaskPage({ me }: { me: Me }) {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const task = useTask(id);
  const products = useProducts();
  const sources = useSources(id);
  const comments = useComments(id);
  const transition = useTransition(id);
  const decide = useDecide(id);
  const archive = useUpdateTask(id);
  const names = useAssigneeNames(task.data ? [task.data.productId] : []);
  const requested = params.get("tab");
  const tab: TabId = isTab(requested) ? requested : "redaction";
  // Heavy tabs (histories, deliveries) load on first visit, then stay mounted.
  const [seen, setSeen] = useState<ReadonlySet<TabId>>(() => new Set([tab]));
  const [archiveReason, setArchiveReason] = useState("");
  const [comment, setComment] = useState("");
  const [pendingTo, setPendingTo] = useState<Task["state"] | null>(null);
  const [reason, setReason] = useState("");

  if (task.isPending) return <Loading label="Chargement de la tâche…" />;
  if (task.isError) return <ErrorState error={task.error} retry={() => void task.refetch()} />;
  const t = task.data;
  const busy = transition.isPending || decide.isPending;
  const actionError = transition.error ?? decide.error;
  const writer = !t.archivedAt && canWrite(me, t.productId);
  const canArchive = writer && t.state === "qualifying" && !t.assigneeId && !t.latestVersion && !t.latestApproval && me.grants.some(g => g.role === "admin" && (g.productId === null || g.productId === t.productId));
  const reviewable = t.state === "awaiting_approval" && canReview(me, t.productId);
  const isAuthor = t.latestVersion?.authorId === me.userId;
  const frozen = FROZEN_STATES.has(t.state);
  const visualMission = t.type.trim().toLowerCase() === "visuel";
  const product = products.data?.find((p) => p.id === t.productId)?.name ?? t.productId;
  const step = WORKFLOW_INDEX[t.state];
  const primary = primaryMove(t.state, t.allowedTransitions);
  const who = assigneeLabel(t, me.userId, names);
  const nextAction = visualMission && t.state === "preparing" ? "Préparer le compte rendu des propositions de visuels" : visualMission && t.state === "approved" ? "Consulter la validation et suivre le brief ; aucune diffusion implicite" : NEXT_ACTION[t.state];

  const openTab = (next: string) => {
    if (!isTab(next)) return;
    setSeen((s) => (s.has(next) ? s : new Set([...s, next])));
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (next === "redaction") n.delete("tab");
        else n.set("tab", next);
        return n;
      },
      { replace: true },
    );
  };

  const move = (to: Task["state"]) => {
    if (REASONED.has(to) && pendingTo !== to) {
      setPendingTo(to);
      return;
    }
    transition.mutate(
      { to, reason: reason.trim() || null },
      {
        onSuccess: () => {
          setPendingTo(null);
          setReason("");
        },
      },
    );
  };

  const count = (n: number | undefined) => (n === undefined ? undefined : <span className="ds-mono">{n}</span>);

  return (
    <article className="task-page ed-page" aria-labelledby="task-title">
      <header className="ed-head">
        <nav className="ed-crumbs" aria-label="Fil d'Ariane">
          <Link to="/library" className="back">
            ← Contenus
          </Link>
          <span aria-hidden="true">/</span>
          <Link to={`/library?product=${encodeURIComponent(t.productId)}`}>{product}</Link>
        </nav>
        <p className="ed-eyebrow ds-mono">
          {product} · {typeLabel(t.type)} · {taskRef(t)}
        </p>
        <h1 id="task-title">{t.title}</h1>
        <p className="task-meta">
          <span className={`chip chip-state state-${t.state}`}>{t.archivedAt ? "Archivée" : STATE_LABELS[t.state]}</span>
          {t.dueAt ? <time dateTime={t.dueAt}>Échéance {dateFmt.format(new Date(t.dueAt))}</time> : <span>Sans échéance</span>}
          <span>Priorité {t.priority}</span>
          {t.assigneeId === me.userId ? <span>Assignée à vous</span> : null}
        </p>
        {t.archivedAt ? <p role="status">Tâche archivée : historique conservé, lecture seule.</p> : null}
      </header>

      <aside className="ed-side" aria-label="Pilotage de la tâche">
        <section aria-labelledby="actions-title" className="ed-card">
          <h2 id="actions-title">Actions</h2>
          {actionError ? <ErrorState error={actionError} /> : null}
          {reviewable ? (
            <div className="stack ed-decision">
              <p className="ed-hint">Validation à quatre yeux : la décision s'applique à la version {t.latestVersion?.n ?? "actuelle"}.</p>
              {isAuthor ? <p className="muted">Vous avez rédigé cette version : la décision revient à une autre personne.</p> : null}
              <label htmlFor="approval-comment">Commentaire (facultatif)</label>
              <textarea id="approval-comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} disabled={busy} />
              <div className="actions">
                <button type="button" className="btn btn-primary" disabled={busy || isAuthor} onClick={() => decide.mutate({ decision: "approved", comment: comment || null })}>
                  Approuver
                </button>
                <button type="button" className="btn btn-danger" disabled={busy || isAuthor} onClick={() => decide.mutate({ decision: "rejected", comment: comment || null })}>
                  Rejeter
                </button>
              </div>
            </div>
          ) : null}
          {t.allowedTransitions.length > 0 ? (
            <div className="stack">
              <div className="ed-moves" role="group" aria-label="Transitions">
                {t.allowedTransitions.map((to) => (
                  <button key={to} type="button" className={to === primary ? "btn btn-primary" : "btn"} disabled={busy} aria-pressed={pendingTo === to} onClick={() => move(to)}>
                    → {STATE_LABELS[to]}
                  </button>
                ))}
              </div>
              {pendingTo ? (
                <div className="stack">
                  <label htmlFor="reason">Motif pour « {STATE_LABELS[pendingTo]} » (facultatif)</label>
                  <textarea id="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} disabled={busy} />
                  <div className="actions">
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => move(pendingTo)}>
                      Confirmer
                    </button>
                    <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setPendingTo(null)}>
                      Annuler
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            !reviewable && <p className="muted">{t.state === "awaiting_approval" ? "En attente d’une validation par une personne habilitée." : "Aucune action disponible pour votre rôle dans cet état."}</p>
          )}
        </section>

        <section aria-labelledby="progress-title" className="ed-card">
          <h2 id="progress-title">Avancement</h2>
          <ol className="ed-steps" aria-label="Progression éditoriale">
            {WORKFLOW_STEPS.map((label, i) => (
              <li key={label} data-state={i < step ? "done" : i === step ? "current" : "todo"} aria-current={i === step ? "step" : undefined}>
                {label}
              </li>
            ))}
          </ol>
          <p className="ed-next">
            <strong>Prochaine étape :</strong> {nextAction}
          </p>
        </section>

        <section aria-labelledby="facts-title" className="ed-card">
          <h2 id="facts-title">Détails</h2>
          <dl className="pq-facts">
            <div>
              <dt>Produit</dt>
              <dd>{product}</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{typeLabel(t.type)}</dd>
            </div>
            <div>
              <dt>Canal</dt>
              <dd>{t.latestVersion ? <BrandLogo brand={t.latestVersion.channel} size={16} /> : null}{t.latestVersion?.channel ?? "À choisir"}</dd>
            </div>
            <div>
              <dt>Responsable</dt>
              <dd>{who.label}</dd>
            </div>
            <div>
              <dt>Relecteur désigné</dt>
              <dd>{t.reviewerId ? (t.reviewerId === me.userId ? "Moi" : (names.get(t.reviewerId) ?? "Personne hors équipe")) : "Non désigné"}</dd>
            </div>
            <div>
              <dt>Série</dt>
              <dd>{t.seriesKey ?? "Aucune"}</dd>
            </div>
            <div>
              <dt>Langue</dt>
              <dd>{t.language ?? "Non précisée"}</dd>
            </div>
            <div>
              <dt>Relecture</dt>
              <dd>{t.latestApproval ? (t.latestApproval.decision === "approved" ? (t.approvalValid ? "Approuvée" : "À revalider") : "Rejetée") : t.state === "awaiting_approval" ? "En attente" : "Non sollicitée"}</dd>
            </div>
          </dl>
          {canArchive ? <details className="card-details"><summary>Archiver la tâche inutilisée</summary><form className="stack" onSubmit={e => { e.preventDefault(); archive.mutate({ version: t.version, archiveReason: archiveReason.trim() }); }}><p>Cette tâche disparaîtra des vues opérationnelles, sans supprimer son historique.</p><label htmlFor="archive-reason">Motif obligatoire</label><textarea id="archive-reason" required maxLength={2000} value={archiveReason} onChange={e => setArchiveReason(e.target.value)} />{archive.isError ? <ErrorState error={archive.error} /> : null}<button type="submit" className="btn btn-danger" disabled={!archiveReason.trim() || archive.isPending}>Confirmer l’archivage</button></form></details> : null}
          {writer ? (
            <details className="card-details">
              <summary>Modifier la tâche</summary>
              <TaskEditForm task={t} me={me} reload={() => void task.refetch()} />
            </details>
          ) : null}
        </section>
      </aside>

      <div className="ed-work">
        <Tabs
          ariaLabel="Espace de rédaction"
          variant="segmented"
          activeId={tab}
          onChange={openTab}
          tabs={[
            {
              id: "redaction",
              label: visualMission ? "Compte rendu" : "Rédaction",
              content: (
                <div className="ed-panel">
                  {t.brief ? (
                    <section aria-labelledby="brief-title" className="ed-brief">
                      <h2 id="brief-title">Brief</h2>
                      <p>{t.brief}</p>
                    </section>
                  ) : null}

                  {visualMission ? (
                    <section className="ed-card stack" aria-labelledby="visual-mission-title">
                      <h2 id="visual-mission-title">Préparer les propositions de visuels</h2>
                      <p>Suivez le brief de cette mission. Pour chaque visuel proposé, consignez la référence du contenu, le sujet, la provenance et les droits d’utilisation, le texte alternatif proposé, ainsi que les éventuels blocages.</p>
                      <p>Ajoutez les liens et justificatifs dans le dossier. Enregistrez ensuite le compte rendu comme version officielle, puis soumettez-le à validation selon les actions disponibles.</p>
                      <p className="muted">Un rendu du kit de marque n’est pas une image de couverture CMS. Aucun article ni post social n’est modifié automatiquement par cette mission.</p>
                      {t.productId === "insight" ? <p><Link className="btn" to="/imports">Consulter les entrées du CMS</Link></p> : null}
                    </section>
                  ) : null}

                  <section aria-labelledby="content-title" className="ed-content">
                    <h2 id="content-title">{visualMission ? "Compte rendu de la mission" : "Contenu"}</h2>
                    {t.latestVersion ? (
                      <>
                        <p className="muted ds-mono ed-version-meta">
                          Version {t.latestVersion.n} · <BrandLogo brand={t.latestVersion.channel} size={14} />{t.latestVersion.channel}
                          {t.latestVersion.aiAssisted ? " · assistée" : ""} · {dateFmt.format(new Date(t.latestVersion.createdAt))}
                        </p>
                        <div className="ed-doc">{t.latestVersion.body}</div>
                      </>
                    ) : (
                      <p className="muted">Aucune version rédigée.</p>
                    )}
                    {t.latestApproval ? (
                      <p className="muted" data-testid="approval">
                        Dernière décision : {t.latestApproval.decision === "approved" ? "approuvée" : "rejetée"}
                        {t.latestApproval.comment ? ` (« ${t.latestApproval.comment} »)` : ""} · {t.approvalValid ? "valable pour cette version" : "ne couvre plus cette version"}
                      </p>
                    ) : null}
                    {writer && frozen ? <p className="muted">Contenu gelé dans cet état : aucune nouvelle version possible.</p> : null}
                    {writer && !frozen ? <VersionForm key={`${me.userId}:${t.id}`} taskId={t.id} userId={me.userId} lastVersionId={t.latestVersion?.id ?? null} lastChannel={t.latestVersion?.channel ?? null} lastBody={t.latestVersion?.body} visualMission={visualMission} /> : null}
                  </section>

                  <section aria-labelledby="assistant-title" className="ed-card">
                    <h2 id="assistant-title">Assistant</h2>
                    <Assistant taskId={t.id} latestVersion={t.latestVersion} writer={writer} frozen={frozen} />
                  </section>
                </div>
              ),
            },
            {
              id: "sources",
              label: "Sources",
              badge: count(sources.data?.length),
              content: (
                <section aria-labelledby="dossier-title" className="ed-card">
                  <h2 id="dossier-title">Dossier</h2>
                  <Dossier taskId={t.id} writer={writer && !frozen} />
                </section>
              ),
            },
            {
              id: "commentaires",
              label: "Commentaires",
              badge: count(comments.data?.length),
              content: (
                <section aria-labelledby="comments-title" className="ed-card">
                  <h2 id="comments-title">Commentaires</h2>
                  <Comments taskId={t.id} me={me} readOnly={Boolean(t.archivedAt)} />
                </section>
              ),
            },
            {
              id: "versions",
              label: "Versions",
              badge: count(t.latestVersion?.n ?? 0),
              content: seen.has("versions") ? (
                <div className="ed-panel">
                  <section aria-labelledby="versions-title" className="ed-card">
                    <h2 id="versions-title">Versions</h2>
                    <VersionHistory taskId={t.id} />
                  </section>
                  <section aria-labelledby="approvals-title" className="ed-card">
                    <h2 id="approvals-title">Historique des approbations (4 yeux)</h2>
                    <ApprovalsHistory taskId={t.id} latestVersionId={t.latestVersion?.id ?? null} />
                  </section>
                  <section aria-labelledby="transitions-title" className="ed-card">
                    <h2 id="transitions-title">Historique des transitions</h2>
                    <TransitionHistory taskId={t.id} />
                  </section>
                </div>
              ) : null,
            },
            {
              id: "diffusion",
              label: "Visuels et diffusion",
              content: seen.has("diffusion") ? (
                <div className="ed-panel">
                  {t.latestVersion && !visualMission ? (
                    <section aria-labelledby="previews-title" className="ed-card">
                      <h2 id="previews-title">Prévisualisations</h2>
                      <ContentPreviews title={t.title} product={product} version={t.latestVersion} />
                    </section>
                  ) : null}
                  <section aria-labelledby="visuals-title" className="ed-card">
                    <h2 id="visuals-title">Visuels</h2>
                    <VisualsSection taskId={t.id} taskTitle={t.title} writer={writer && !frozen} />
                  </section>
                  <section aria-labelledby="publication-title" className="ed-card">
                    <h2 id="publication-title">Publication</h2>
                    {visualMission ? <p className="muted">Ne planifiez pas de diffusion pour une mission de préparation ou de contrôle visuel sauf instruction explicite du brief.</p> : null}
                    <PublicationSection task={t} writer={writer} />
                  </section>
                </div>
              ) : null,
            },
          ]}
        />
      </div>
    </article>
  );
}

function ApprovalsHistory({ taskId, latestVersionId }: { taskId: string; latestVersionId: string | null }) {
  const approvals = useApprovals(taskId);
  if (approvals.isPending) return <Loading label="Chargement des approbations…" />;
  if (approvals.isError) return <ErrorState error={approvals.error} retry={() => void approvals.refetch()} />;
  if (approvals.data.length === 0) return <p className="muted">Aucune décision d’approbation enregistrée pour cette tâche.</p>;
  return (
    <ol className="ds-timeline" aria-label="Décisions d'approbation">
      {[...approvals.data].reverse().map((a) => {
        const current = latestVersionId !== null && a.contentVersionId === latestVersionId;
        return (
          <li key={a.id} className="ds-timeline-item" data-tone={a.decision === "approved" ? "success" : "danger"}>
            <div className="ds-timeline-meta">
              <time dateTime={a.createdAt}>{dateFmt.format(new Date(a.createdAt))}</time>
              <span className={`chip chip-state state-${a.decision === "approved" ? "approved" : "rejected"}`}>{a.decision === "approved" ? "Approuvée" : "Rejetée"}</span>
              <span className="chip">{current ? "Version actuelle" : "Version antérieure"}</span>
            </div>
            {a.comment ? <p className="prose">{a.comment}</p> : <p className="muted">Sans commentaire.</p>}
          </li>
        );
      })}
    </ol>
  );
}

function TransitionHistory({ taskId }: { taskId: string }) {
  const history = useTransitionHistory(taskId);
  if (history.isPending) return <Loading label="Chargement de l'historique…" />;
  if (history.isError) return <ErrorState error={history.error} retry={() => void history.refetch()} />;
  if (history.data.length === 0) return <p className="muted">Aucune transition.</p>;
  return (
    <ol className="timeline" reversed>
      {[...history.data].reverse().map((h) => (
        <li key={h.id}>
          <p>
            {STATE_LABELS[h.fromState]} → <strong>{STATE_LABELS[h.toState]}</strong>
            <span className="muted"> · {dateFmt.format(new Date(h.createdAt))}</span>
          </p>
          {h.reason ? <p className="prose">{h.reason}</p> : null}
        </li>
      ))}
    </ol>
  );
}
