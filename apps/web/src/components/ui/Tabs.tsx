import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";

export type TabItem = {
  id: string;
  label: ReactNode;
  badge?: ReactNode;
  content: ReactNode;
};

// WAI-ARIA Tabs primitive following modern-web-guidance:
// - Single-row horizontally scrollable tablist (never wraps).
// - Active state drawn via CSS border on ::after for Forced Colors mode.
// - Omits aria-controls (no screen reader uses it).
// - Inactive panels stay mounted with the native HTML [hidden] attribute.
export function Tabs({
  ariaLabel,
  tabs,
  activeId,
  onChange,
  variant = "underline",
}: {
  ariaLabel: string;
  tabs: readonly TabItem[];
  activeId: string;
  onChange: (nextId: string) => void;
  /** "segmented": pill group for switching views of the same object (Stitch view switcher). */
  variant?: "underline" | "segmented";
}) {
  const baseId = useId();
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (tabs.length === 0) return;
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex !== null) {
      e.preventDefault();
      const target = tabs[nextIndex];
      if (target) {
        onChange(target.id);
        btnRefs.current[nextIndex]?.focus();
      }
    }
  };

  return (
    <div>
      <div className="ds-tablist" role="tablist" aria-label={ariaLabel} data-variant={variant === "segmented" ? variant : undefined}>
        {tabs.map((t, i) => {
          const selected = t.id === activeId;
          return (
            <button
              key={t.id}
              ref={(el) => {
                btnRefs.current[i] = el;
              }}
              id={`${baseId}-tab-${t.id}`}
              type="button"
              role="tab"
              className="ds-tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(t.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              <span>{t.label}</span>
              {t.badge !== undefined ? <span className="count">{t.badge}</span> : null}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          className="ds-tabpanel"
          aria-labelledby={`${baseId}-tab-${t.id}`}
          hidden={t.id !== activeId}
        >
          {t.content}
        </div>
      ))}
    </div>
  );
}
