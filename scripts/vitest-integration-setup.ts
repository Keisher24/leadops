import { resetTestDatabase, testDatabaseUrl } from "../packages/db/src/testing";

/** Recreates the test schema from migrations once per integration run. */
export default async function setup(): Promise<void> {
  try {
    await resetTestDatabase();
  } catch (error) {
    throw new Error(
      `Integration database unavailable at ${new URL(testDatabaseUrl()).host}. ` +
        `Start one with \`pnpm db:local\` or \`docker compose up -d db\`. Cause: ${String(error)}`,
    );
  }
}
