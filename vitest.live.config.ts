import { defineConfig } from "vitest/config";
import base from "./vitest.config";

// Only the tests that call the real Gemini API. They do not use the database.
export default defineConfig({
  resolve: base.resolve,
  test: { include: ["tests/live/**/*.live.ts"], testTimeout: 150_000 },
});
