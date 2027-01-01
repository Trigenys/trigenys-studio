import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Notify runs as another workers.dev Worker of the same Cloudflare account. A
// plain fetch between two such Workers is refused (HTTP 404, error 1042)
// unless global_fetch_strictly_public is set, and Node-based tests cannot see
// that: the flag itself is the guard.
const configs = ["wrangler.production.jsonc", "wrangler.jsonc"];

describe("Worker configuration", () => {
  for (const file of configs) {
    it(`${file} lets the Worker fetch other Workers of the account`, () => {
      const text = readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url).href), "utf8");
      expect(text).toMatch(/"compatibility_flags":\s*\[[^\]]*"global_fetch_strictly_public"/);
    });

    // The shared Neon database sleeps after 5 idle minutes. A tick shorter than
    // that keeps it awake all month and exhausts its compute quota.
    it(`${file} lets the database sleep between ticks and still publishes on time`, () => {
      const text = readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url).href), "utf8");
      const crons = [...(/"crons":\s*\[([^\]]*)\]/.exec(text)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      expect(crons).toHaveLength(1);
      const interval = Number(/^\*\/(\d+) \* \* \* \*$/.exec(crons[0] ?? "")?.[1]);
      expect(interval).toBeGreaterThanOrEqual(15);
      expect(60 % interval).toBe(0); // evenly spaced, with the hourly jobs' tick at minute 0
      const lead = Number(/"PUBLISH_LEAD_MINUTES":\s*"(\d+)"/.exec(text)?.[1]);
      expect(lead).toBeGreaterThan(interval);
    });
  }
});
