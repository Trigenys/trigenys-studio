import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";

const config = JSON.parse(readFileSync(new URL("../wrangler.staging.jsonc", import.meta.url), "utf8"));

describe("Studio staging qualification configuration", () => {
  it("pins the staging Worker and distinct managed storage identities", () => {
    expect(config.name).toBe("trigenys-studio-staging-api");
    expect(config.hyperdrive).toEqual([{ binding: "HYPERDRIVE", id: "appfactory-managed-hyperdrive" }]);
    expect(config.r2_buckets).toEqual([{ binding: "VISUALS", bucket_name: "staging-trigenys-studio-media-isolated" }]);
  });

  it("has no public ingress, scheduler or shared resource bindings", () => {
    expect(config.workers_dev).toBe(false);
    expect(config.preview_urls).toBe(false);
    for (const key of ["routes", "triggers", "services", "env", "queues", "d1_databases", "kv_namespaces", "durable_objects", "unsafe"]) {
      expect(config).not.toHaveProperty(key);
    }
  });

  it("has explicit mock integrations and no production identities or endpoints", () => {
    for (const mode of ["PUBLISHER", "CMS", "RADAR", "METRICS", "EMAIL", "WHATSAPP", "LLM", "MEDIA"]) {
      expect(config.vars["INTEGRATION_" + mode + "_MODE"]).toBe("mock");
    }
    for (const flag of ["ROADMAP_SYNC_ENABLED", "RECONCILIATION_SYNC_ENABLED", "INSIGHT_STUDIO_PUBLISHING_ENABLED", "ALLOW_DEMO_IMPORTS"]) {
      expect(config.vars[flag]).toBe("false");
    }
    expect(config.vars.WHATSAPP_NOTIFY_EVENTS).toBe("");
    for (const [key, value] of Object.entries(config.vars)) {
      expect(key).not.toMatch(/TOKEN|SECRET|PASSWORD|API_KEY/i);
      expect(String(value)).not.toMatch(/https?:\/\//i);
    }
    for (const key of ["AUTH_BASE_URL", "OIDC_ISSUER", "OIDC_RESOURCE", "EDITORIAL_OS_BASE_URL", "INSIGHT_BASE_URL", "SEO_STUDIO_BASE_URL"]) {
      expect(config.vars).not.toHaveProperty(key);
    }
  });
});
