import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Database } from "./client";
import { backfill } from "./services/crm";

/** Kept out of the package index so web bundles never reference the migrations folder. */
export const MIGRATIONS_FOLDER = new URL("../migrations", import.meta.url).pathname;

export async function runMigrations(db: Database): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  await backfill(db);
}
