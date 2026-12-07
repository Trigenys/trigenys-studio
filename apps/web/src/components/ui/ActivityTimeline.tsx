import type { ReactNode } from "react";
import { StatusBadge, type BadgeTone } from "./StatusBadge";

export type TimelineEvent = {
  id: string;
  title: ReactNode;
  timestamp: string;
  timestampLabel?: string;
  actor?: ReactNode;
  tone?: BadgeTone;
  badge?: ReactNode;
  aiAssisted?: boolean;
  detail?: ReactNode;
};

export function ActivityTimeline({
  events,
  ariaLabel = "Historique d'activité",
}: {
  events: readonly TimelineEvent[];
  ariaLabel?: string;
}) {
  if (events.length === 0) return null;
  return (
    <ol className="ds-timeline" aria-label={ariaLabel}>
      {events.map((ev) => (
        <li key={ev.id} className="ds-timeline-item" data-tone={ev.tone}>
          <div className="ds-timeline-meta">
            <time dateTime={ev.timestamp}>{ev.timestampLabel ?? ev.timestamp}</time>
            {ev.actor ? <span>· {ev.actor}</span> : null}
            {ev.badge ? <StatusBadge tone={ev.tone ?? "neutral"}>{ev.badge}</StatusBadge> : null}
            {ev.aiAssisted ? <StatusBadge tone="accent">Assisté par IA</StatusBadge> : null}
          </div>
          <div>
            <strong>{ev.title}</strong>
          </div>
          {ev.detail ? <div className="muted">{ev.detail}</div> : null}
        </li>
      ))}
    </ol>
  );
}
