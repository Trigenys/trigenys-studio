import { useId, useState, type ReactNode } from "react";

export function Tooltip({ content, children }: { content: ReactNode; children: (tooltipId: string) => ReactNode }) {
  const id = useId();
  const [dismissed, setDismissed] = useState(false);

  return (
    <span
      className="ds-tooltip-wrap"
      onPointerEnter={() => setDismissed(false)}
      onFocus={() => setDismissed(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setDismissed(true);
      }}
    >
      {children(id)}
      <span id={id} role="tooltip" className="ds-tooltip" data-dismissed={dismissed || undefined}>
        {content}
      </span>
    </span>
  );
}
