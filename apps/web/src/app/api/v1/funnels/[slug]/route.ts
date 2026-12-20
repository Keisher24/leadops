import { getPublishedFunnel } from "@leadops/db";
import { getLeadMagnet } from "@leadops/domain";
import { getDb } from "@/lib/server/db";
import { json, publicError } from "@/lib/server/public-api";

export const dynamic = "force-dynamic";

/** Public: the published questions and branding for one campaign. No private config. */
export async function GET(_request: Request, ctx: RouteContext<"/api/v1/funnels/[slug]">) {
  const { slug } = await ctx.params;
  const funnel = await getPublishedFunnel(getDb(), slug);
  if (!funnel) return publicError(404, "not_found", "This campaign is not available.");
  const guide = getLeadMagnet(funnel.artifact);
  return json({
    campaign: { slug: funnel.slug, name: funnel.campaignName },
    brand: { name: funnel.workspaceName },
    form: { version: funnel.formVersion, definition: funnel.form },
    guide: guide ? { title: guide.title, demo: guide.demo } : null,
  });
}
