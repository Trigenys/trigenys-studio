/** Ordered stages of a record, the current one marked with aria-current. */
export function StageSteps({ label, stages, current }: { label: string; stages: readonly { id: string; label: string }[]; current: string }) {
  const index = stages.findIndex((s) => s.id === current);
  return (
    <ol className="demo-steps" aria-label={label}>
      {stages.map((s, i) => (
        <li key={s.id} data-state={i < index ? "done" : i === index ? "current" : "next"} aria-current={i === index ? "step" : undefined}>
          <span className="demo-step-num" aria-hidden="true">
            {i + 1}
          </span>
          {s.label}
          {i < index ? <span className="visually-hidden"> (franchie)</span> : null}
        </li>
      ))}
    </ol>
  );
}
