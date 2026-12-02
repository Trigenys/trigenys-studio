# Studio — scoped SEO snapshot integration (2026-12-02)

## Deployment evidence

The existing SEO API Worker was last deployed on 2026-10-15 and had no Workers Builds trigger. Main revision `5a94f7b917ec4497b239d42e7d7f8ddfcff7debc` contains the scoped `GET /v1/studio/summary` route and tests. Keep existing Hyperdrive, API/MCP credentials and GitHub broker. No new Worker, database, scheduled collection, or broad credential.

Cloudflare repository connection `818095be-a235-463d-a6fb-5b17404c0899`; API production trigger `54953dc9-6eb8-4165-a5cc-2f5a728d4290` on main, filtered to API/core/test/config paths; existing AppFactory Workers Builds token. Build: npm ci --ignore-scripts, typecheck, test, worker:typecheck, wrangler dry run. Deploy: wrangler deploy --config backend/wrangler.production.jsonc --keep-vars. Existing MCP Worker is unchanged. First build `b980bfad-85ec-4628-9f19-956e926fbb08` completed successfully for the exact main revision (verified through Cloudflare Builds).

Dedicated `SEO_STUDIO_READ_TOKEN` generated inside Cloudflare execution and installed in both Workers; presence verified, token not returned. This is a read-only bearer, separate from the existing administrative token. Do not rotate existing credentials.

## Acceptance gate

Before merging this Studio configuration, confirm SEO API build and exact revision, scoped secret still present, and current Studio roadmap flag. Live Studio and current main both have ROADMAP_SYNC_ENABLED=true after the independent roadmap qualification. Preserve the exact current main configuration and add only SEO_STUDIO_BASE_URL. Recheck before merging; do not change other integrations. The summary reader is independent of INTEGRATION_METRICS_MODE, which remains mock.

After release, request editorial report for each allowed product; compare SEO checkedAt, windows and values with latest stored snapshot. Unavailable products must remain unavailable, never zero by default. Do not dispatch collection or publish anything. Verify no unrelated focus leaked. Record observations on #66. Existing staging remains unconfirmed; CI and production smoke test do not constitute staging proof.

If the API build fails, leave Studio configuration unmerged. On failed live validation, inspect response/contract and bindings; revert the new base URL if needed. Preserve CMS and roadmap availability.
