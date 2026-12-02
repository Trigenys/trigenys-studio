# Visual upload migration — expand before application deployment

Production inspection on 2026-12-02: visual_asset contains no rows; brand_kit_id and brand_kit_hash are NOT NULL; migration journal ends at 0012_watch_reports. Existing release trigger observes services/api/**, so a combined migration+feature merge can deploy the Worker before AppFactory's database job completes. This migration-only PR deliberately retains current application code and contract. Migration 0013 drops NOT NULL on two kit provenance columns and adds a CHECK requiring both kit fields for existing renderers, both NULL for external PNG uploads. The currently deployed renderer still supplies both. No records are removed or rewritten; no new infrastructure.

Acceptance order:
1. CI succeeds on the exact migration-only revision.
2. Merge migration-only change; existing AppFactory infrastructure workflow applies migration. Existing automatic Worker deploy is compatible even if it precedes the migration.
3. Verify Neon columns nullable, CHECK present, and Drizzle migration receipt for 0013; verify existing Studio Worker healthy.
4. Reconcile feature PR #80 on migrated main, rerun impacted required CI, then merge and deploy. Do not expose upload functionality before database receipt.
5. Isolated authenticated test (not Tiffany's real task), confirm private R2 bytes, review binding and absence of external publication. Do not manually insert a journal entry.

No new CI workflow or release automation. This expands the existing schema first; source schema typing catches up in #80. The interim schema snapshot is intentionally ahead of source typing until #80 lands.
