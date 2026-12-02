# Editorial radar readiness

## Observed architecture (2026-12-02)
- Existing ChatGPT editorial radar creates drafts directly in Insight; use the actual CMS inventory for these drafts. Do not generate a second set of suggestions by polling a prototype indiscriminately.
- Editorial OS repository provides `GET /api/operator/runs` (topic_decision, updated_after, limit <= 100). The Cloudflare account has `trigenys-editorial-os-staging-api`, protected by an Access application named Trigenys Editorial OS - Staging. This is not evidence that the operational radar uses this backend.
- The Worker checks an Access assertion and injects its operator token. Studio's current bearer-only adapter cannot be assumed to pass this boundary. Do not disable Access or reuse the operator's write-capable credentials. A scoped service-authenticated read endpoint or an explicit read-only Access policy and server-side method/path enforcement must be verified first.

## Operational data
Studio refuses to ingest mock adapters unless `ALLOW_DEMO_IMPORTS=true` is explicitly configured in a test/local environment. Existing `mock-*` records are hidden from operational list/detail and mutation routes without deleting audit data. A request for all sources only runs available real adapters; the UI reports which source ran. Existing test task and related alerts require separate reviewed archival. Fetch upstream before opening the database write transaction.

## Acceptance before live radar
1. Identify the actual source of proposals and verify a sample against the active radar. If current radar produces CMS drafts, import those via Insight; avoid treating a draft as a new topic requiring a separate article.
2. Verify staging service authentication with read-only scope and a valid Access policy, with write endpoints denied. No credentials in logs or source.
3. Verify proposal status PROPOSE, gate A, correct product mapping, valid dates and HTTP(S) sources; no mock or unrelated verticals.
4. Replay identical sync and prove idempotency; verify no duplicate article/diffusion produced. Validate real production deployment before changing live mode.

No automation was stopped or changed by this increment. No new compute or cron is required for manual synchronization.
