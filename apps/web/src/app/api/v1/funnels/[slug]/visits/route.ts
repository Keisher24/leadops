import { countVisit } from "@leadops/db";
import { isSameOrigin } from "@/lib/authz";
import { clientKey } from "@/lib/rate-limit";
import { getDb } from "@/lib/server/db";
import { env } from "@/lib/server/env";
import { publicError } from "@/lib/server/public-api";
import { visitLimiter } from "@/lib/server/rate-limits";

export const dynamic = "force-dynamic";

/** Adds one to today's anonymous total. Nothing about the visitor is read into storage. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/funnels/[slug]/visits">) {
  if (!isSameOrigin(request.headers, env().APP_URL))
    return publicError(403, "bad_origin", "Cross-origin requests are not accepted.");
  if (!visitLimiter().check(clientKey(request.headers)).allowed)
    return publicError(429, "rate_limited", "Too many requests.");
  const { slug } = await ctx.params;
  if (!(await countVisit(getDb(), slug)))
    return publicError(404, "not_found", "This campaign is not available.");
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
