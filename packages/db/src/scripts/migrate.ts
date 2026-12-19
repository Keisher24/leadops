import { createDb } from "../client";
import { runMigrations } from "../migrate";
import { databaseUrl } from "./env";

const handle = createDb(databaseUrl(), { max: 1, applicationName: "leadops-migrate" });
try {
  await runMigrations(handle.db);
  console.log("migrations applied");
} finally {
  await handle.close();
}
