# Editorial series — persistence design (issue #132, increment 02a)

## MCD / MLD
Product 1:N EditorialSeries 1:N EditorialSeason 1:N EditorialEpisode; Episode 0:1 Task and 0:1 CMS article reference.
- editorial_series PK (product_id, series_key), title, timestamps.
- editorial_season PK (product_id, series_key, season), FK to series, time_zone, optimistic version, timestamps.
- editorial_episode PK (product_id, series_key, season, episode_key), FK to season; position, title, brief, preparation/review/publication instants, nullable task_id and cms_ref, timestamps.
- Task candidate key (product_id,id); composite FK makes cross-product association impossible even through SQL. Task and CMS references unique when non-null. CMS ref is opaque globally namespaced (e.g. insight:123), not a foreign key to a remote DB. Restrict deletion to retain evidence; archived linked tasks remain linked.

## Invariants and transaction boundary
Uniqueness for logical identity, sequence position and publication slot; bounded position and text; ordered timestamps. Cross-row chronological order, timezone validity, consecutive positions and season cardinality are aggregate invariants checked by createSeriesPlan in a future transaction repository. Version belongs to season aggregate; all episode edits must acquire the season lock and compare version before changing any row, then increment in the same transaction. No route or agent can write these tables yet. Existing idempotency wrapper executes before recording its result; do not rely on it alone. Materialization must create task, link episode, and audit atomically under season lock or use a durable outbox plus reconciliation for remote effects. No new state machine; task owns workflow, CMS owns publication. No task or CMS write in this increment.

## Proof and limitations
SQL migration 0015 is additive; schema, snapshot and journal prepared together. Snapshot manually constructed following existing format; regenerate/check with the pinned Drizzle Kit before merge. PGlite tests exercise DB constraints and task deletion restriction; actual parallel PostgreSQL behavior, staging migration/lock duration, grants, aggregate repository and RBAC/REST are not yet qualified. Creating the redundant unique task index can lock writes; measure staging and select rollout window before production. Existing task rows untouched. No production migration authorized here.

References: https://www.postgresql.org/docs/17/ddl-constraints.html ; https://orm.drizzle.team/docs/indexes-constraints ; https://www.postgresql.org/docs/current/explicit-locking.html .
