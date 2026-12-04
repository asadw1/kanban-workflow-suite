/**
 * @file tsup.config.ts
 * @description Production bundle config for the API server. Emits one ESM entry per process (HTTP server and queue worker) for
 * Node 20+. Workspace packages stay external and resolve through pnpm's node_modules links.
 */
import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/worker.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  sourcemap: true,
  clean: true,
});
