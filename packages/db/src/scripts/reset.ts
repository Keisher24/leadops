import { sql } from "drizzle-orm";
import { createDb } from "../client";
import { runMigrations } from "../migrate";
import { seedDemoData } from "../seed";
import { assertSafeTarget, databaseUrl } from "./env";

const url = databaseUrl();
assertSafeTarget(url, "reset");
const handle = createDb(url, { max: 1, applicationName: "leadops-reset" });
try {
  await handle.db.execute(sql`drop schema if exists public cascade`);
  await handle.db.execute(sql`drop schema if exists drizzle cascade`);
  await handle.db.execute(sql`create schema public`);
  await runMigrations(handle.db);
  const result = await seedDemoData(handle.db, {
    password: process.env.SEED_DEMO_PASSWORD || "leadops-demo-password",
    leadCount: Number(process.env.SEED_LEAD_COUNT || 60),
  });
  console.log(`database reset; seeded ${result.leads} synthetic leads`);
} finally {
  await handle.close();
}
