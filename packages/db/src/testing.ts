import { sql } from "drizzle-orm";
import { createDb, type Database, type DbHandle } from "./client";
import { runMigrations } from "./migrate";

/** Integration tests use a dedicated database that is wiped on every run. */
export function testDatabaseUrl(): string {
  return process.env.TEST_DATABASE_URL ?? "postgres://leadops:leadops@localhost:5432/leadops_test";
}

export function createTestDb(): DbHandle {
  const url = testDatabaseUrl();
  if (!/leadops_test|_test\b|test_/.test(new URL(url).pathname)) {
    throw new Error(`refusing to run destructive tests against non-test database ${new URL(url).pathname}`);
  }
  return createDb(url, { max: 10, applicationName: "leadops-test" });
}

/** Empties every application table (keeps schema and migrations). */
export async function truncateAll(db: Database): Promise<void> {
  const result = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  const tables = result.rows.map((r) => `"public"."${r.tablename}"`);
  if (tables.length > 0) await db.execute(sql.raw(`truncate ${tables.join(", ")} restart identity cascade`));
}

/** Drops and recreates the test schema from migrations (integration global setup). */
export async function resetTestDatabase(): Promise<void> {
  const handle = createTestDb();
  try {
    await handle.db.execute(sql`drop schema if exists public cascade`);
    await handle.db.execute(sql`drop schema if exists drizzle cascade`);
    await handle.db.execute(sql`create schema public`);
    await runMigrations(handle.db);
  } finally {
    await handle.close();
  }
}
