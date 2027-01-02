/** Position after the last row received: `before` alone would skip rows sharing its timestamp. */
export interface PageCursor {
  before: string;
  beforeId: string;
}

/** A short page is the last one: no cursor. */
export function nextCursor<T extends { id: string }>(page: readonly T[], pageSize: number, at: (row: T) => string): PageCursor | undefined {
  const last = page[page.length - 1];
  return last && page.length >= pageSize ? { before: at(last), beforeId: last.id } : undefined;
}
