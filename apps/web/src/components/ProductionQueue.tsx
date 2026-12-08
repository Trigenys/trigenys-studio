import type { Task } from "@trigenys/studio-contracts";
import { Link } from "react-router";
import { NEXT_ACTION, STATE_LABELS, WORKFLOW_INDEX, WORKFLOW_STEPS, isLate } from "../views";
import { STATE_TONE, assigneeLabel, taskRef, typeLabel } from "./TaskList";
import { Avatar, StatusBadge } from "./ui";

// Production queue chrome, after Stitch 06: a stage strip that breaks the
// current view down by editorial stage (and filters it), and the "Brief actif"
// panel for the selected card. Both are derived from the task list only.

export const STAGES = [
  { id: "brief", label: "Brief", states: ["qualifying"] },
  { id: "writing", label: "Rédaction", states: ["preparing", "visuals", "needs_fix", "rejected"] },
  { id: "review", label: "Relecture", states: ["reviewing"] },
  { id: "approval", label: "Approbation", states: ["awaiting_approval"] },
  { id: "scheduling", label: "Programmation", states: ["approved", "scheduled", "failed"] },
  { id: "published", label: "Publié", states: ["published", "measured"] },
] as const satisfies readonly { id: string; label: string; states: readonly Task["state"][] }[];

export type StageId = (typeof STAGES)[number]["id"];
export const stageById = (id: string | null) => STAGES.find((s) => s.id === id);
export const inStage = (t: Task, stage: (typeof STAGES)[number]) => (stage.states as readonly Task["state"][]).includes(t.state);

export function StageStrip({ tasks, stage, onStage }: { tasks: Task[]; stage: StageId | null; onStage: (id: StageId | null) => void }) {
  const total = tasks.length;
  return (
    <div className="pq-stages" role="group" aria-label="Étapes de production">
      {STAGES.map((s) => {
        const n = tasks.filter((t) => inStage(t, s)).length;
        const pressed = stage === s.id;
        const alert = s.id === "approval" && n > 0 ? "warn" : s.id === "writing" && tasks.some((t) => inStage(t, s) && (t.state === "needs_fix" || t.state === "rejected")) ? "danger" : undefined;
        return (
          <button
            key={s.id}
            type="button"
            className="pq-stage"
            aria-pressed={pressed}
            data-tone={alert}
            data-empty={n === 0 || undefined}
            onClick={() => onStage(pressed ? null : s.id)}
          >
            <span className="pq-stage-label">{s.label}</span>
            <span className="ds-mono pq-stage-count">
              {n}
              <span className="visually-hidden"> {n > 1 ? "contenus" : "contenu"}</span>
            </span>
            <span className="pq-stage-bar" aria-hidden="true">
              <span style={{ inlineSize: `${total ? Math.round((n / total) * 100) : 0}%` }} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

const dueFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export function BriefPanel({
  task,
  now,
  productNames,
  assigneeNames,
  meId,
}: {
  task: Task;
  now: Date;
  productNames: Map<string, string>;
  assigneeNames: Map<string, string>;
  meId: string;
}) {
  const late = isLate(task, now);
  const product = productNames.get(task.productId) ?? task.productId;
  const step = WORKFLOW_INDEX[task.state];
  const who = assigneeLabel(task, meId, assigneeNames);
  return (
    <aside id="pq-brief" className="pq-brief" aria-labelledby="pq-brief-title" aria-live="polite">
      <div className="pq-brief-head">
        <h2 id="pq-brief-title">
          Brief actif <span className="ds-mono">· {taskRef(task)}</span>
        </h2>
        <StatusBadge tone={late ? "danger" : (STATE_TONE[task.state] ?? "neutral")}>{late ? "En retard" : STATE_LABELS[task.state]}</StatusBadge>
      </div>
      <p className="pq-brief-title">{task.title}</p>
      <p className="ds-mono pq-brief-meta">
        <Avatar name={product} size="sm" /> {product} · {typeLabel(task.type)} · v{task.version}
      </p>
      {task.brief.trim() ? (
        <p className="pq-brief-text">{task.brief}</p>
      ) : (
        <p className="pq-brief-text" data-empty="">
          Brief non renseigné : précisez l'angle, l'audience et l'appel à l'action dans l'éditeur.
        </p>
      )}

      <ol className="pq-steps" aria-label="Avancement">
        {WORKFLOW_STEPS.map((label, i) => (
          <li key={label} data-state={i < step ? "done" : i === step ? "current" : "todo"} aria-current={i === step ? "step" : undefined}>
            <span aria-hidden="true" />
            {label}
          </li>
        ))}
      </ol>

      <div className="pq-next" data-tone={late ? "danger" : undefined}>
        <span>Prochaine étape</span>
        <strong>{NEXT_ACTION[task.state]}</strong>
      </div>

      <dl className="pq-facts">
        <div>
          <dt>Responsable</dt>
          <dd>{who.label}</dd>
        </div>
        <div>
          <dt>Échéance</dt>
          <dd>{task.dueAt ? <time dateTime={task.dueAt}>{dueFmt.format(new Date(task.dueAt))}</time> : "Aucune"}</dd>
        </div>
      </dl>

      <div className="pq-brief-actions">
        <Link to={`/tasks/${task.id}`} className="btn btn-primary">
          Ouvrir dans l'éditeur<span className="visually-hidden"> : {task.title}</span>
        </Link>
        <Link to={`/calendar?product=${encodeURIComponent(task.productId)}`} className="btn">
          Voir le calendrier
        </Link>
      </div>
    </aside>
  );
}
