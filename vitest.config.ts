import { randomBytes } from "node:crypto";
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    env: { TRACKER_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"), ALLOWED_EMAILS: "jarrod@example.test,joel@example.test,robby@example.test,sam@example.test" },
    fileParallelism: false,
    isolate: true,
    hookTimeout: 30000,
    testTimeout: 30000,
    setupFiles: ["./tests/setup.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
