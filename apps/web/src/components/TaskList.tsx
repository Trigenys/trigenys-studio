import type { Task } from "@trigenys/studio-contracts";
import { Link } from "react-router";
import { NEXT_ACTION, STATE_LABELS, isLate } from "../views";
import { Avatar, StatusBadge, type BadgeTone } from "./ui";

// Production queue cards, after Stitch 06: reference, type and product on
// top, the title as the only link, the next action and due date, then who
// holds the task. With `onSelect`, a card can be previewed in the side brief.

const dateFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const STATE_TONE: Partial<Record<Task["state"], BadgeTone>> = {
  qualifying: "neutral",
  preparing: "neutral",
  reviewing: "accent",
  visuals: "neutral",
  awaiting_approval: "warn",
  approved: "success",
  scheduled: "accent",
  published: "success",
  measured: "success",
  needs_fix: "danger",
  rejected: "danger",
  failed: "danger",
};
const PRIORITY: Record<number, { label: string; tone: BadgeTone }> = {
  3: { label: "Urgente", tone: "danger" },
  2: { label: "Priorité haute", tone: "warn" },
  1: { label: "Prioritaire", tone: "accent" },
};

export const taskRef = (t: Pick<Task, "id">) => `#${t.id.replace(/-/g, "").slice(0, 4).toUpperCase()}`;
export const typeLabel = (type: string) => type.charAt(0).toUpperCase() + type.slice(1);

export function assigneeLabel(t: Pick<Task, "assigneeId">, meId: string | undefined, names: Map<string, string> | undefined) {
  if (!t.assigneeId) return { label: "Non assignée", avatar: null };
  if (t.assigneeId === meId) return { label: "Vous", avatar: names?.get(t.assigneeId) ?? "Vous" };
  const name = names?.get(t.assigneeId);
  return { label: name ?? "Assignée", avatar: name ?? null };
}

export function TaskList({
  tasks,
  now,
  productNames,
  assigneeNames,
  meId,
  selectedId,
  onSelect,
}: {
  tasks: Task[];
  now: Date;
  productNames: Map<string, string>;
  assigneeNames?: Map<string, string>;
  meId?: string;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  return (
    <ul className="task-list pq-list">
      {tasks.map((t) => {
        const late = isLate(t, now);
        const selected = onSelect !== undefined && t.id === selectedId;
        const prio = PRIORITY[t.priority];
        const who = assigneeLabel(t, meId, assigneeNames);
        return (
          <li key={t.id} className={late ? "task late" : "task"} data-selected={selected || undefined}>
            <div className="pq-card-head">
              <span className="ds-mono pq-ref">
                {taskRef(t)} · {typeLabel(t.type)} · {productNames.get(t.productId) ?? t.productId}
              </span>
              <StatusBadge tone={late ? "danger" : (STATE_TONE[t.state] ?? "neutral")}>
                {late ? `En retard · ${STATE_LABELS[t.state]}` : STATE_LABELS[t.state]}
              </StatusBadge>
            </div>
            <Link to={`/tasks/${t.id}`} className="pq-title">
              {t.title}
            </Link>
            <p className="pq-sub">
              {NEXT_ACTION[t.state]}
              {t.dueAt ? (
                <>
                  {" · "}
                  <time dateTime={t.dueAt} className={late ? "due late" : "due"}>
                    {dateFmt.format(new Date(t.dueAt))}
                  </time>
                </>
              ) : (
                <span className="pq-nodate"> · sans échéance</span>
              )}
            </p>
            <div className="pq-foot">
              <span className="pq-person">
                {who.avatar ? <Avatar name={who.avatar} size="sm" /> : <span className="pq-avatar-empty" aria-hidden="true" />}
                {who.label}
              </span>
              {prio ? <StatusBadge tone={prio.tone}>{prio.label}</StatusBadge> : null}
              {onSelect ? (
                <button type="button" className="btn btn-sm pq-preview" aria-pressed={selected} aria-controls="pq-brief" onClick={() => onSelect(t.id)}>
                  Aperçu<span className="visually-hidden"> du brief : {t.title}</span>
                </button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
