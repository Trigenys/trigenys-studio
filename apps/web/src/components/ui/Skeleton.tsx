export function Skeleton({
  width = "100%",
  height = 14,
  className = "",
}: {
  width?: number | string;
  height?: number | string;
  className?: string;
}) {
  return <span className={`ds-skeleton ${className}`.trim()} style={{ width, height }} aria-hidden="true" />;
}

export function SkeletonStack({ rows = 3, label = "Chargement…" }: { rows?: number; label?: string }) {
  return (
    <div className="card stack" role="status" aria-live="polite" aria-busy="true">
      <span className="visually-hidden">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} width={i === rows - 1 ? "68%" : "100%"} height={16} />
      ))}
    </div>
  );
}
