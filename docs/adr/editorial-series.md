# ADR — Editorial Campaigns & Series (proposed, issue #132)

## Context and decision
Studio owns editorial intent; existing tasks own production and approval; CMS owns the article and actual publication; Buffer owns delivery observations. Keep existing monorepo and pipeline; do not make a parallel publisher. ADR 0006/0007/0009 remain binding; any CMS write capability requires explicit future decision and authorization.

First slice: pure domain, explicit episode keys and ordered publication instants, separate preparation and review deadlines, deterministic production intents. Product + series + season + episode identity remains stable across title/time changes. Explicit offset instants are canonical UTC; IANA zone is for display. Recurrence expansion, holidays and DST ambiguity are future policy, not guessed by this slice. No auto-publish or automatic catch-up after a missed publication window. Late episodes require operator review.

## Patterns and evidence
- Bounded Context: https://martinfowler.com/bliki/BoundedContext.html
- Scheduler Agent Supervisor: https://learn.microsoft.com/en-us/azure/architecture/patterns/scheduler-agent-supervisor
- Idempotent API: https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/
- Transactional Outbox when durable cross-system dispatch is needed: https://learn.microsoft.com/en-us/azure/architecture/databases/guide/transactional-outbox-cosmos
No new dependency, service, queue or cron. The current planner is pure; keys alone do not guarantee exactly-once. Require atomic unique constraints and durable results, with conflict rejection for same key/different command. Separate explicit revision commands from create retries.

## Next slices
1. PostgreSQL/Drizzle aggregate and optimistic versions; uniqueness scoped to product, season, episode, task and CMS reference; atomic task materialization/link/audit or durable reconciliation. Do not silently detach archived tasks.
2. Product RBAC + audit via existing REST and MCP adapters. Generated OpenAPI and client. Complete authorized snapshot for planner; fail closed on conflicts. Reschedule requires version check and downstream reconciliation; actual publication status is an observed CMS fact, not inferred from task state.
3. React list/detail/calendar with overdue and blocked states; no edits to frozen content. One task per episode is an assumption to validate with bilingual CMS contract.
4. Existing Radar reads Studio due episodes, claims with durable lease/expiry, writes drafts idempotently; link CMS provenance and approved revision. Existing distribution takes only confirmed published content. Use bounded retries, lease fencing and reconciliation; consider outbox only for remote dispatch. Keep human approval separation and verify CMS scheduled revision cannot drift.
5. Pilot industrial-strategies-s01, eight weekly episodes. Do not seed production until API, CI, staging and approval gates are qualified.

## RAIDER
Risks: stale observations, duplicate tasks, timezone and deadline drift, approval bypass. Assumption: a bilingual article and a production task per episode. Dependencies: pipeline, existing auth/audit/idempotency and CMS contract. Evidence: deterministic unit tests in editorial-series.test.ts; API/DB/web/production proof pending. Results: domain only, no runtime integration or deployment.
