# Operational contract tracking — revised requirements

Source: revised service agreement dated 2026-11-09, articles 5–7, latest document version titled Logo Clair; verify signed revision before activating contractual targets. No personal or payment data is copied here.

## Requirements
- Two publications per week per network: LinkedIn, Facebook, Threads, across products (six total), excluding additional event posts. Adaptation per network counts as a separate publication.
- At least two distinct showcases per month for Précis Translator and two for Atelier Maître, included in the weekly social volume, not additional quotas.
- Weekly written report within two working days: articles and visuals checked, publications by network, blockers, corrections, incidents and next priorities.
- Monthly report: actual publications and available impressions, interactions, clicks, account evolution; improvements. No guaranteed sales/click/follower outcomes.
- Contract term 2026-11-09 through 2027-02-08; no automatic renewal. No permanent availability or 24/7 moderation. Access failures are reported and scheduling reasonably adjusted.

## Current gap
`contractObjective` is monthly and product-bound; `deliveries_sent` only measures Studio deliveries. It cannot express a cross-product weekly quota, distinct product showcases, contract start/end, event exclusion, responsibility or imported externally confirmed sends. Do not multiply 2/week by 4 and save as a monthly target, or count scheduled Buffer exports as sent. No quota has been provisioned in production by this change.

## Acceptance for contract tracking
- Group weekly by channel and unique verified provider delivery ID, across authorized product scope; explicit timezone Africa/Douala, week boundaries and contract dates. No implied obligation outside the contract.
- Distinct product showcase identity; multiple platform adaptations count once towards product showcase, separately towards channel quota.
- Mark event posts excluded from minimum and track access blockers without scoring unavailable work as missed.
- Reconcile existing Insight/Buffer export IDs and verify actual sent status; no double counting between sources. Separate unknown data from a true zero.
- Weekly report with reviewable source evidence, and monthly reporting with available verified metrics; no fictitious KPIs.
- Agree scope and signed revision with administrators before activation. Do not modify live objectives based solely on a draft document.

## Implemented operational evidence
The editorial monthly report now includes optional weeklyEvidence: whole Monday–Sunday weeks intersecting the selected month, in Africa/Douala (UTC+01:00), across the authorized product filter. Only rows marked sent in Studio, with a provider external ID and sentAt, are counted, deduplicated by external ID within each week. This is operational evidence, not confirmed real social delivery or contractual attribution; sentAt may be the observation time, legacy mock records may exist, events are not yet classified, and external records are absent. No compliance ratio is produced. Whole weeks can appear in adjacent monthly reports; do not sum them as monthly totals.

## SEO Monitor integration gap
Verified repository docs: https://github.com/Trigenys/trigenys-seo-monitor/blob/main/docs/api-mcp.md . The deployed control plane serves GET /v1/snapshots/latest and GET /v1/dashboard (existing persisted GSC windows), not Studio's expected GET /v1/metrics?kind=...&ref=... . Do not enable the current adapter against this API as if compatible. Reuse persisted snapshots through an explicitly scoped read-only service binding or endpoint; no new collector, no duplicate cron, no copying broad write credentials. GSC windows and per-property aggregates are not per-article or social impressions; do not sum domain and prefix properties or overlapping seven-day windows. Preserve exact observation dates and missing-data semantics. Social metrics require a separate verified Buffer or network source.

## Buffer reporting — 2026-12-02
The documented Post API exposes sentAt, externalLink and structured error { message }; the existing adapter now requests those fields and passes the actual send timestamp through dispatch. Legacy deliveries are not backfilled; when a provider omits its timestamp the existing observation-time fallback remains. Reconciliation requires explicit organization and a complete bounded lookup, otherwise a human must reconcile. No resend or new publication was authorized.
Buffer's experimental analytics queries are personal-workflow only and the vendor explicitly advises against relying on them for production reporting: https://support.buffer.com/en-us/articles/what-is-buffers-api-GtIYIQilz5 and https://developers.buffer.com/examples/get-post-metrics.html . A metric value may default to zero when the network did not report it (https://developers.buffer.com/reference.html). Do not enable these as contractual KPIs. Prefer supported Insights export with provenance and coverage, or a supported network analytics API, after access and scope verification. Existing SEO windows remain separate. No subscription or secrets changed.
