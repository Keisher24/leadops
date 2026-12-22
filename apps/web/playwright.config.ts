import { defineConfig, devices } from "@playwright/test";

// Synthetic webhook secrets for this run only, shared by the tests and the server they start.
process.env.META_APP_SECRET ||= "e2e-only-meta-app-secret";
process.env.META_VERIFY_TOKEN ||= "e2e-only-meta-verify-token";

/**
 * E2E runs against a production build (`pnpm build` first) and the seeded database
 * from the repository-root .env. No external services are contacted.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [
    // Signs in once per role and stores the session, keeping well under the sign-in rate limit.
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, dependencies: ["setup"] },
  ],
  webServer: {
    command: "pnpm start",
    url: "http://localhost:3000/healthz",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
