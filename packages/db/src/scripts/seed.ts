import { createDb } from "../client";
import { seedDemoData } from "../seed";
import { assertSafeTarget, databaseUrl } from "./env";

const url = databaseUrl();
assertSafeTarget(url, "seed");
const password = process.env.SEED_DEMO_PASSWORD || "leadops-demo-password";
const leadCount = Number(process.env.SEED_LEAD_COUNT || 60);
if (!Number.isInteger(leadCount) || leadCount < 0 || leadCount > 5_000) {
  throw new Error(
    "SEED_LEAD_COUNT must be an integer between 0 and 5000 (scale seeding arrives with the M6 load tests)",
  );
}
const handle = createDb(url, { max: 1, applicationName: "leadops-seed" });
try {
  const result = await seedDemoData(handle.db, { password, leadCount });
  console.log(
    result.created
      ? `seeded ${result.leads} synthetic leads across ${Object.keys(result.workspaces).length} demo workspaces`
      : "demo workspace already exists; nothing to do (use pnpm db:reset to start over)",
  );
} finally {
  await handle.close();
}
