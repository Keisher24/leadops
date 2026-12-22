import { MAX_QUEUE_PAGE, queue, queueTotal } from "@leadops/db";
import { withActor } from "@/lib/server/api";
import { getDb } from "@/lib/server/db";
import { json, publicError } from "@/lib/server/public-api";

export const dynamic = "force-dynamic";

/** Lead queue: `view`, `stage`, `q` and `page` (20 per page, stable order). */
export const GET = withActor({ permission: "leads.read" }, async (request, actor) => {
  const params = new URL(request.url).searchParams;
  const text = (name: string) => params.get(name) ?? "";
  const page = Number(params.get("page") ?? 0);
  const [view, stage, q] = [text("view"), text("stage"), text("q").trim()];
  if (
    !Number.isInteger(page) ||
    page < 0 ||
    page > MAX_QUEUE_PAGE ||
    `${view}${stage}`.length > 60 ||
    q.length > 120
  )
    return publicError(400, "invalid_query", "Check the view, stage, search or page.");
  const [rows, count] = await Promise.all([
    queue(getDb(), actor, view, q, page, stage),
    queueTotal(getDb(), actor, view, q, stage),
  ]);
  return json({
    ...count,
    page,
    hasMore: rows.length > 20 && page < MAX_QUEUE_PAGE,
    leads: rows.slice(0, 20).map(({ l, c, owner, segment, permission }) => ({
      id: l.id,
      name: c.fullName,
      company: c.company,
      stage: l.stage,
      segment,
      score: l.assessment?.score ?? null,
      source: l.source,
      owner,
      contactable: permission,
      nextActionAt: l.nextActionAt,
      createdAt: l.createdAt,
    })),
  });
});
