import type { HTMLAttributes, ReactNode } from "react";

export type BadgeTone = "neutral" | "accent" | "success" | "warn" | "danger";

export type StatusBadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: BadgeTone;
  children: ReactNode;
};

export function StatusBadge({ tone = "neutral", className = "", children, ...rest }: StatusBadgeProps) {
  return (
    <span className={`ds-badge ${className}`.trim()} data-tone={tone} {...rest}>
      {children}
    </span>
  );
}
