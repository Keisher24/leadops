import "server-only";
import { createDb, type DbHandle } from "@leadops/db";
import { env } from "./env";

const globalForDb = globalThis as unknown as { leadopsDb?: DbHandle };

/** One pool per server process (survives dev hot reloads). */
export function getDb() {
  globalForDb.leadopsDb ??= createDb(env().DATABASE_URL, { max: 10, applicationName: "leadops-web" });
  return globalForDb.leadopsDb.db;
}
