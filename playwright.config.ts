import "dotenv/config";
import { defineConfig } from "@playwright/test";

const PORT = "3300";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  forbidOnly: true, // a forgotten test.only must not hide the other tests
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Uses the browser already on this computer. Set E2E_BROWSER=msedge for Edge.
    channel: process.env.E2E_BROWSER || "chrome",
    trace: "retain-on-failure", // a recording to help explain a failed test
  },
  webServer: {
    command: "node tests/e2e/server.mjs",
    env: { E2E_PORT: PORT },
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
