import { isRole, type Role } from "@leadops/domain";
import { asc, eq } from "drizzle-orm";
import type { Executor } from "../client";
import { membership, workspace } from "../schema";

export interface MembershipSummary {
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  isDemo: boolean;
  role: Role;
}

export async function listMemberships(db: Executor, userId: string): Promise<MembershipSummary[]> {
  const rows = await db
    .select({
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      workspaceSlug: workspace.slug,
      isDemo: workspace.isDemo,
      role: membership.role,
    })
    .from(membership)
    .innerJoin(workspace, eq(workspace.id, membership.workspaceId))
    .where(eq(membership.userId, userId))
    .orderBy(asc(membership.createdAt), asc(workspace.id));
  return rows.filter((r): r is MembershipSummary => isRole(r.role));
}

/**
 * Chooses the active membership for a request. A requested workspace is honoured only if
 * the user is a member of it; otherwise the user's first membership is used. Never
 * returns a workspace the user does not belong to.
 */
export function selectMembership(
  memberships: MembershipSummary[],
  requestedWorkspaceId: string | null | undefined,
): MembershipSummary | null {
  if (requestedWorkspaceId) {
    const match = memberships.find((m) => m.workspaceId === requestedWorkspaceId);
    if (match) return match;
  }
  return memberships[0] ?? null;
}
