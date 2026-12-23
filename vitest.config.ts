import "dotenv/config";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path("./src"),
      // "server-only" is a Next.js build guard; tests already run on the server.
      "server-only": path("./node_modules/server-only/empty.js"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: "./tests/global-setup.ts",
    // Tests only ever see the test database, never your real one.
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      GEMINI_API_KEY: "", // these tests must never call the real Gemini
      SESSION_SECRET: "test-only-secret-test-only-secret-1234",
      // One test student sends far more than a real one. limits.test.ts sets its own.
      RATE_LIMIT_AI_PER_MINUTE: "1000",
      RATE_LIMIT_INTERVIEWS_PER_MINUTE: "1000",
    },
    silent: "passed-only", // show logs only for failing tests
  },
});
