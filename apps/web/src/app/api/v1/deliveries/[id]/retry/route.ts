import { randomUUID } from "node:crypto";
import { retryDelivery } from "@leadops/db";
import { apiError, withActor } from "@/lib/server/api";
import { getDb } from "@/lib/server/db";
import { json } from "@/lib/server/public-api";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Re-queues a failed or needs-review guide email in the caller's workspace. */
export const POST = withActor<RouteContext<"/api/v1/deliveries/[id]/retry">>(
  { permission: "leads.write", mutation: true },
  async (_request, actor, ctx) => {
    const { id } = await ctx.params;
    if (!UUID.test(id)) return apiError(404, "not_found", "Delivery not found.");
    const result = await retryDelivery(getDb(), {
      workspaceId: actor.workspaceId,
      deliveryId: id,
      actorUserId: actor.userId,
      correlationId: randomUUID(),
    });
    if (result.kind === "not_found") return apiError(404, "not_found", "Delivery not found.");
    if (result.kind === "not_retryable") {
      return apiError(409, "not_retryable", `A delivery that is ${result.status} cannot be retried.`);
    }
    return json({ status: "queued", sendGeneration: result.sendGeneration }, 202);
  },
);
