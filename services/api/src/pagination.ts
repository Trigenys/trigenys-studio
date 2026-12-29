import { desc, lt, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

// Responses carry milliseconds while Postgres keeps microseconds, and rows can
// share a timestamp: the cursor compares (timestamp at ms precision, id).
const atMs = (column: AnyPgColumn) => sql`date_trunc('milliseconds', ${column})`;

export const newestFirst = (column: AnyPgColumn, id: AnyPgColumn): SQL[] => [desc(atMs(column)), desc(id)];

export function olderThan(column: AnyPgColumn, id: AnyPgColumn, before?: string, beforeId?: string): SQL | undefined {
  if (!before) return undefined;
  const at = new Date(before);
  return beforeId ? sql`(${atMs(column)}, ${id}) < (${at.toISOString()}::timestamptz, ${beforeId}::uuid)` : lt(column, at);
}
