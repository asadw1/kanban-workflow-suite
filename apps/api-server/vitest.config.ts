/**
 * @file vitest.config.ts
 * @description Unit-test runner config for the API server. Mirrors the `@/` alias from
 * tsconfig so tests import modules exactly as production code does. Coverage is gated near
 * 100%; the composition root and type-only files are excluded because they hold no logic.
 */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Integration tests need a real database; they run via vitest.integration.config.ts.
    exclude: ["src/**/*.integration.test.ts", "node_modules/**"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // index.ts and worker.ts only wire real infrastructure (listen, signals, BullMQ); everything
      // they call is tested. rebalance-worker.ts is thin BullMQ glue with no branching logic of
      // its own; it is covered end to end by the Redis integration test, not by mocks.
      exclude: [
        "src/worker.ts",
        "src/queues/rebalance-worker.ts",
        "src/**/*.test.ts",
        "src/integration/**",
        "src/index.ts",
        "src/**/*.types.ts",
        "src/testing/**",
      ],
      thresholds: { lines: 98, functions: 98, branches: 95, statements: 98 },
    },
  },
});
