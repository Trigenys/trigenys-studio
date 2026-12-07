export function Pagination({
  page,
  totalPages,
  totalItems,
  onPageChange,
  ariaLabel = "Pagination",
}: {
  page: number;
  totalPages: number;
  totalItems?: number;
  onPageChange: (nextPage: number) => void;
  ariaLabel?: string;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav className="ds-pagination" aria-label={ariaLabel}>
      <span aria-live="polite">
        Page <strong>{page}</strong> sur <strong>{totalPages}</strong>
        {totalItems !== undefined ? ` (${totalItems} éléments)` : ""}
      </span>
      <div className="actions">
        <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          Précédent
        </button>
        <button type="button" className="btn btn-sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
          Suivant
        </button>
      </div>
    </nav>
  );
}
