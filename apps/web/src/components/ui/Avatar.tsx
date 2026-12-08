export function initialsOf(source: string | null | undefined): string {
  const text = (source || "TS").trim();
  const parts = text.split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
  return text.slice(0, 2).toUpperCase();
}

/** Decorative initials disc; the name it stands for must be written next to it. */
export function Avatar({ name, size = "md" }: { name: string | null | undefined; size?: "sm" | "md" | "lg" }) {
  return (
    <span className="ds-avatar" data-size={size} aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}
