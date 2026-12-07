import { useMemo, useState, type ReactNode } from "react";

export type DataColumn<Row> = {
  id: string;
  header: string;
  numeric?: boolean;
  sortValue?: (row: Row) => string | number;
  render: (row: Row) => ReactNode;
};

// Responsive DataTable following modern-web-guidance:
// - Focusable scroll region (tabIndex={0} role="region") with container-type: inline-size.
// - Sticky thead; when stackable is enabled, transforms into stacked cards under
//   @container (max-width: 520px) and hides thead with display: none.
export function DataTable<Row>({
  caption,
  ariaLabel,
  columns,
  rows,
  rowKey,
  emptyLabel = "Aucune donnée disponible.",
  stackable = false,
}: {
  caption?: string;
  ariaLabel: string;
  columns: readonly DataColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  emptyLabel?: ReactNode;
  stackable?: boolean;
}) {
  const [sort, setSort] = useState<{ colId: string; dir: "asc" | "desc" } | null>(null);

  const sortedRows = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.id === sort.colId);
    if (!col?.sortValue) return rows;
    const extract = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = extract(a);
      const vb = extract(b);
      const cmp =
        typeof va === "number" && typeof vb === "number"
          ? va - vb
          : String(va).localeCompare(String(vb), "fr", { numeric: true });
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [rows, columns, sort]);

  const toggleSort = (colId: string) => {
    setSort((prev) => {
      if (!prev || prev.colId !== colId) return { colId, dir: "asc" };
      if (prev.dir === "asc") return { colId, dir: "desc" };
      return null;
    });
  };

  if (rows.length === 0) {
    return (
      <p className="state state-empty" role="status">
        {emptyLabel}
      </p>
    );
  }

  return (
    <div className="ds-table-region" role="region" aria-label={ariaLabel} tabIndex={0}>
      <table className="ds-table" aria-label={ariaLabel} data-stackable={stackable || undefined}>
        {caption ? <caption className="visually-hidden">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((col) => {
              const activeSort = sort?.colId === col.id ? sort.dir : null;
              const ariaSort = col.sortValue
                ? activeSort === "asc"
                  ? "ascending"
                  : activeSort === "desc"
                    ? "descending"
                    : "none"
                : undefined;
              return (
                <th key={col.id} scope="col" className={col.numeric ? "ds-table-num" : undefined} aria-sort={ariaSort}>
                  {col.sortValue ? (
                    <button type="button" className="ds-sort-btn" onClick={() => toggleSort(col.id)}>
                      <span>{col.header}</span>
                      <span aria-hidden="true">{activeSort === "asc" ? "↑" : activeSort === "desc" ? "↓" : "↕"}</span>
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((col) => (
                <td key={col.id} data-label={col.header} className={col.numeric ? "ds-table-num" : undefined}>
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
