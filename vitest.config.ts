import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@uiux-agent/schema": path.join(rootDir, "packages/schema/src/index.ts"),
      "@uiux-agent/core": path.join(rootDir, "packages/core/src/index.ts"),
      "@uiux-agent/ingest": path.join(rootDir, "packages/ingest/src/index.ts"),
      "@uiux-agent/composer": path.join(rootDir, "packages/composer/src/index.ts"),
      "@uiux-agent/server": path.join(rootDir, "packages/server/src/index.ts"),
      "@uiux-agent/sdk": path.join(rootDir, "packages/sdk/src/index.ts"),
      "@uiux-agent/studio": path.join(rootDir, "packages/studio/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
