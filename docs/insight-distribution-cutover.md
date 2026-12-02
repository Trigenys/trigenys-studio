# Insight distribution cutover

## Current ownership
Insight and its existing automation remain the distribution owner. Studio may prepare and review content, but must not send live Insight posts until explicit cutover. `INSIGHT_STUDIO_PUBLISHING_ENABLED=true` is a production cutover switch, not a general feature flag. Both cron and manual outbox use dispatchTuning. Do not enable it while another producer can schedule the same content.

## Reconciliation checklist
- Read persisted Insight exports with `buffer-list-posts`, all pages, without refresh; distinguish stored states from current remote evidence.
- Match actual Buffer channel IDs and approved product mappings; names alone are not identities. Verify Agens Studio versus Trigenys Group. Never change existing remote schedules just to import inventory.
- Refresh remote IDs in bounded batches; retain source post ID, locale, channel ID, export ID, provider ID, intended date, last observed state and verification time. Failed or ambiguous records require explicit review.
- Decide single ownership of each pending export. Do not recreate a remote draft or scheduled post as a new delivery. No automatic adoption of a remote post without the corresponding content approval and provenance.
- Pause only the old distribution producer at the agreed handover, preserve editorial radar if it does not publish; ensure no outstanding jobs can still send. Verify pending queues and remote IDs. Then enable the cutover switch after human review.
- Rollback: disable Studio publishing first; reconcile any handed-off deliveries before reactivating the prior owner.

## Ambiguous mutation outcomes
Network loss, timeout, upstream failure or GraphQL error can occur after mutation execution. Reconcile via lookup; a missing or ambiguous match is not evidence of non-delivery. Failed deliveries marked `Manual reconciliation required:` cannot be retried or cancelled via ordinary routes. Keep audit and obtain provider evidence before recovery. A dedicated reviewed resolution workflow is still required. This is a conservative hold, not a complete cross-system deduplication protocol.

## Proof of done
Test in staging with mocks, then verify actual channel inventory and remote statuses read-only. No public send during reconciliation. Explicitly confirm that the old producer is stopped and no unresolved remote delivery remains before enabling Studio. No new infrastructure or provider credentials should be purchased for this cutover.
