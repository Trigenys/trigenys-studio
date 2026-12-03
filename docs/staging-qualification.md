# Studio staging qualification (issue #66 / AppFactory #211)

The checked-in `services/api/wrangler.staging.jsonc` is a **qualification candidate**, not an authorized deployment configuration. It deliberately has no public ingress, cron, external identity provider, authentication origin, live integration or shared service binding. All integration adapters are mock. The Hyperdrive placeholder is not a real resource identifier.

Use AppFactory's existing reviewed isolation machinery (PRs #220, #221, #222, #224), not the production infrastructure workflow, direct Wrangler deployment, or production credentials. The TypeScript staging guard remains active.

## Preflight inventory (2026-12-03)

Cloudflare inventory identified `trigenys-studio-api`, `trigenys-studio-production` Hyperdrive and `trigenys-studio-media` R2. No dedicated Studio staging Worker, Hyperdrive or bucket was identified in the returned inventory. Editorial OS staging exists separately. Do not substitute any of these existing production resources.

## Required release gates

1. Confirm cost/quota and independently qualify an empty staging database environment and restricted role; no production copy or inherited access. Configure only the dedicated staging connection secret.
2. Verify dedicated Hyperdrive origin and R2 ownership, private managed domain and absent custom domains. The staged R2 name is `staging-trigenys-studio-media-isolated`.
3. Wire AppFactory's strict qualification gate into the reviewed build and pin the exact Worker name, revision and generated configuration. No deployment while the #220 guard remains active.
4. Qualify protected ingress and a staging-only authentication origin and secret; this candidate intentionally omits them, and authenticated application requests cannot yet be qualified. No production Auth/Notify/CMS/Buffer connection.
5. Run a controlled runtime acceptance test with synthetic data, then qualify the dedicated read-only Radar identity separately: restriction on Editorial OS before Access grant, positive and negative route tests, no editorial effects.

The existing Studio CI tests the candidate configuration, not live cloud behavior. Do not claim runtime qualification based on these tests. Production Radar remains mock; no publication or scheduling changes.
