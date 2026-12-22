import { replayFailedJobs } from "@leadops/db";
import { withActor } from "@/lib/server/api";
import { getDb } from "@/lib/server/db";
import { json } from "@/lib/server/public-api";

export const dynamic = "force-dynamic";

/** Owner only. Requeues failed imports and Meta leads, which are idempotent and send nothing. */
export const POST = withActor({ permission: "outbox.replay", mutation: true }, async (_request, actor) =>
  json({ replayed: await replayFailedJobs(getDb(), actor) }, 202),
);
