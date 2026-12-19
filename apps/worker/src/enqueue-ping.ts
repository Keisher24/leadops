import { randomUUID } from "node:crypto";
import { loadBaseEnv } from "@leadops/config";
import { createDb, DEMO_WORKSPACE_SLUG, enqueueJob, schema } from "@leadops/db";
import { eq } from "drizzle-orm";

/** Enqueues a no-side-effect ping job for the demo workspace (pipeline smoke check). */
const env = loadBaseEnv();
const handle = createDb(env.DATABASE_URL, { max: 1, applicationName: "leadops-enqueue" });
try {
  const [ws] = await handle.db
    .select({ id: schema.workspace.id })
    .from(schema.workspace)
    .where(eq(schema.workspace.slug, DEMO_WORKSPACE_SLUG));
  const correlationId = randomUUID();
  const id = await enqueueJob(handle.db, {
    type: "system.ping",
    payload: { requestedBy: "cli" },
    workspaceId: ws?.id ?? null,
    correlationId,
  });
  console.log(`enqueued system.ping job ${id} (correlation ${correlationId})`);
} finally {
  await handle.close();
}
