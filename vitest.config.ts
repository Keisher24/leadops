import { defineConfig } from "vitest/config";

const shared = {
  exclude: ["**/node_modules/**", "**/.next/**", "**/dist/**", "tests/e2e/**", "apps/web/e2e/**"],
};

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["{packages,apps}/*/src/**/*.test.ts"],
          exclude: [...shared.exclude, "**/*.int.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "integration",
          include: ["{packages,apps}/*/src/**/*.int.test.ts"],
          exclude: shared.exclude,
          environment: "node",
          globalSetup: ["./scripts/vitest-integration-setup.ts"],
          // Tests share one real Postgres database; run files serially.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
