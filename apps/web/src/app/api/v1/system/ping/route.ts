import { randomUUID } from "node:crypto";
import { enqueueJob, recordAudit } from "@leadops/db";
import { NextResponse } from "next/server";
import { withActor } from "@/lib/server/api";
import { getDb } from "@/lib/server/db";

export const dynamic = "force-dynamic";

/**
 * Owner-only pipeline check: enqueues a side-effect-free `system.ping` job and audits the
 * request in the same transaction. The worker processes it asynchronously.
 */
export const POST = withActor({ permission: "outbox.replay", mutation: true }, async (_request, actor) => {
  const correlationId = randomUUID();
  const jobId = await getDb().transaction(async (tx) => {
    const id = await enqueueJob(tx, {
      type: "system.ping",
      payload: { requestedBy: "workspace_owner" },
      workspaceId: actor.workspaceId,
      correlationId,
    });
    await recordAudit(tx, {
      workspaceId: actor.workspaceId,
      actorType: "user",
      actorUserId: actor.userId,
      action: "system.ping.requested",
      targetType: "outbox_job",
      targetId: id,
      correlationId,
    });
    return id;
  });
  return NextResponse.json({ jobId, correlationId, status: "queued" }, { status: 202 });
});
