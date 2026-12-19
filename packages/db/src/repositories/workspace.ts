import type { PipelineStage } from "@leadops/domain";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Executor } from "../client";
import { activity, campaign, formVersion, lead, policyVersion, workspace } from "../schema";

export interface WorkspaceOverview {
  workspace: { id: string; name: string; slug: string; timeZone: string; isDemo: boolean };
  totalLeads: number;
  leadsByStage: Partial<Record<PipelineStage, number>>;
  leadsLast7Days: number;
  unassignedNewLeads: number;
  campaigns: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
    formKey: string;
    formVersion: number;
    policyKey: string;
    policyVersion: number;
    leadCount: number;
  }>;
  lastActivityAt: Date | null;
}

/** Workspace-scoped overview; every query filters by the caller's workspace id. */
export async function getWorkspaceOverview(
  db: Executor,
  workspaceId: string,
  now = new Date(),
): Promise<WorkspaceOverview | null> {
  const [ws] = await db
    .select({
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      timeZone: workspace.timeZone,
      isDemo: workspace.isDemo,
    })
    .from(workspace)
    .where(eq(workspace.id, workspaceId))
    .limit(1);
  if (!ws) return null;

  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const [stageRows, [counts], campaignRows, [last]] = await Promise.all([
    db
      .select({ stage: lead.stage, count: sql<number>`count(*)::int` })
      .from(lead)
      .where(eq(lead.workspaceId, workspaceId))
      .groupBy(lead.stage),
    db
      .select({
        recent: sql<number>`count(*) filter (where ${lead.createdAt} >= ${weekAgo})::int`,
        unassignedNew: sql<number>`count(*) filter (where ${lead.stage} = 'new' and ${lead.assignedUserId} is null)::int`,
      })
      .from(lead)
      .where(eq(lead.workspaceId, workspaceId)),
    db
      .select({
        id: campaign.id,
        name: campaign.name,
        slug: campaign.slug,
        status: campaign.status,
        formKey: formVersion.formKey,
        formVersion: formVersion.version,
        policyKey: policyVersion.policyKey,
        policyVersion: policyVersion.version,
        leadCount: sql<number>`(select count(*)::int from ${lead} where ${lead.workspaceId} = ${campaign.workspaceId} and ${lead.campaignId} = ${campaign.id})`,
      })
      .from(campaign)
      .innerJoin(
        formVersion,
        and(eq(formVersion.id, campaign.formVersionId), eq(formVersion.workspaceId, campaign.workspaceId)),
      )
      .innerJoin(
        policyVersion,
        and(
          eq(policyVersion.id, campaign.policyVersionId),
          eq(policyVersion.workspaceId, campaign.workspaceId),
        ),
      )
      .where(eq(campaign.workspaceId, workspaceId))
      .orderBy(desc(campaign.createdAt)),
    db
      .select({ at: sql<Date | null>`max(${activity.occurredAt})` })
      .from(activity)
      .where(eq(activity.workspaceId, workspaceId)),
  ]);

  const leadsByStage: Partial<Record<PipelineStage, number>> = {};
  let totalLeads = 0;
  for (const row of stageRows) {
    leadsByStage[row.stage] = row.count;
    totalLeads += row.count;
  }
  return {
    workspace: ws,
    totalLeads,
    leadsByStage,
    leadsLast7Days: counts?.recent ?? 0,
    unassignedNewLeads: counts?.unassignedNew ?? 0,
    campaigns: campaignRows,
    lastActivityAt: last?.at ? new Date(last.at) : null,
  };
}
