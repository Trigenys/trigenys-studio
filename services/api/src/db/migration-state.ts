// Schema currency: compares the migrations applied to a database (as
// drizzle-kit records them in "drizzle"."drizzle_migrations", whose
// created_at is the journal entry's `when`) with a migration journal.
// Shared by the readiness probe and the deploy-time schema guard.

export type JournalEntry = { tag: string; when: number };
export type AppliedMigrations = { count: number; latestAppliedAt: number | null };
export type MigrationState = "current" | "behind" | "unknown";

export function journalEntries(journal: unknown): JournalEntry[] {
  const entries = (journal as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(entries) || entries.length < 1) throw new Error("migration journal has no entries");
  return entries.map((entry: unknown) => {
    const { tag, when } = (entry ?? {}) as { tag?: unknown; when?: unknown };
    if (typeof tag !== "string" || typeof when !== "number" || !Number.isSafeInteger(when)) throw new Error("migration journal entry invalid");
    return { tag, when };
  });
}

export function latestWhen(entries: readonly JournalEntry[]): number {
  return Math.max(...entries.map((e) => e.when));
}

// Journal entries the database has not applied yet, oldest first.
export function missingMigrations(entries: readonly JournalEntry[], latestAppliedAt: number | null): JournalEntry[] {
  return entries.filter((e) => latestAppliedAt === null || e.when > latestAppliedAt).sort((a, b) => a.when - b.when);
}

export function migrationState(applied: AppliedMigrations | null, expectedLatestAt: number): MigrationState {
  if (!applied || applied.latestAppliedAt === null) return "unknown";
  return applied.latestAppliedAt >= expectedLatestAt ? "current" : "behind";
}
