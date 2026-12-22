import { importStatus, startImport } from "@leadops/db";
import { withActor } from "@/lib/server/api";
import { getDb } from "@/lib/server/db";
import { json, publicError } from "@/lib/server/public-api";
import { isUuid } from "@/lib/uuid";

export const dynamic = "force-dynamic";

/** Queues the background commit. Safe to repeat. */
export const POST = withActor<RouteContext<"/api/v1/imports/[id]/start">>(
  { permission: "leads.write", mutation: true },
  async (_request, actor, ctx) => {
    const { id } = await ctx.params;
    if (!isUuid(id) || !(await startImport(getDb(), actor, id)))
      return publicError(404, "not_found", "This import has no rows to add, or it has expired.");
    return json({ import: await importStatus(getDb(), actor, id) }, 202);
  },
);
