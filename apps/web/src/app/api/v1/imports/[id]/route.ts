import { importStatus } from "@leadops/db";
import { withActor } from "@/lib/server/api";
import { getDb } from "@/lib/server/db";
import { json, publicError } from "@/lib/server/public-api";
import { isUuid } from "@/lib/uuid";

export const dynamic = "force-dynamic";

export const GET = withActor<RouteContext<"/api/v1/imports/[id]">>(
  { permission: "leads.write" },
  async (_request, actor, ctx) => {
    const { id } = await ctx.params;
    const status = isUuid(id) ? await importStatus(getDb(), actor, id) : null;
    return status ? json({ import: status }) : publicError(404, "not_found", "Import not found.");
  },
);
