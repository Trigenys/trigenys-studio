# Insight CMS rollout — Worker redirect compatibility

2026-12-02. Studio release 8a0bb169577700cf369865948bef86f25ac353ef deployed successfully, with CMS live and publisher mock. Authenticated CMS sync returned 502 before contacting Insight: `Invalid redirect value. Use "follow" or "manual". To use "error", enable the fetch_redirect_error compatibility flag.` Stored social inventory returned null. Unit mocks did not expose the Worker-specific runtime restriction.

Corrective action: use `redirect: "manual"` on all four affected read-only authenticated adapters. Existing non-2xx checks reject redirect responses rather than following them. No compatibility flag change, no credential rotation, no publishing. Regression tests assert manual mode and fail-closed response handling. Verify deployed Worker, actual CMS sync, report inventory and repeated idempotent import after delivery. Do not interpret an unavailable inventory as zero. Do not assert credential mismatch until the request reaches the actual upstream.

A real rollback/isolated staging qualification remains unproven; the incident demonstrates why unit tests and dry-run bundling alone are insufficient. Preserve other runtime settings, including independent roadmap probe. No new hosting or scheduled automation.
