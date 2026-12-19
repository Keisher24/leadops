import "server-only";
import { listMemberships, selectMembership } from "@leadops/db";
import type { Permission } from "@leadops/domain";
import { headers } from "next/headers";
import { cache } from "react";
import { type Actor, type AuthDecision, authorize } from "../authz";
import { getAuth } from "./auth";
import { getDb } from "./db";

/**
 * Resolves the authenticated actor for this request. Workspace and role are derived
 * from the session user's memberships in the database, never from client input.
 */
export const resolveActor = cache(async (): Promise<{ userId: string | null; actor: Actor | null }> => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return { userId: null, actor: null };
  const memberships = await listMemberships(getDb(), session.user.id);
  const membership = selectMembership(memberships, null);
  if (!membership) return { userId: session.user.id, actor: null };
  return {
    userId: session.user.id,
    actor: {
      userId: session.user.id,
      name: session.user.name,
      email: session.user.email,
      workspaceId: membership.workspaceId,
      workspaceName: membership.workspaceName,
      workspaceSlug: membership.workspaceSlug,
      isDemoWorkspace: membership.isDemo,
      role: membership.role,
    },
  };
});

export async function authorizeRequest(permission?: Permission): Promise<AuthDecision> {
  return authorize(await resolveActor(), permission);
}
