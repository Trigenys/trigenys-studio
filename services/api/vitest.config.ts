import { defineConfig } from "vitest/config";

// Route and service integration tests migrate a fresh PGlite database or use
// isolated PostgreSQL. Parallel CI load can exceed Vitest's 5s default even
// when all assertions pass. Bound the suite uniformly; production timeouts
// and explicit scenario-specific test limits are unchanged.
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], testTimeout: 30000, hookTimeout: 30000 },
});
