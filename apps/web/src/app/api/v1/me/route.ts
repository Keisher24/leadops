import { permissionsFor } from "@leadops/domain";
import { NextResponse } from "next/server";
import { withActor } from "@/lib/server/api";

export const dynamic = "force-dynamic";

export const GET = withActor({}, async (_request, actor) =>
  NextResponse.json(
    {
      user: { id: actor.userId, name: actor.name, email: actor.email },
      workspace: {
        id: actor.workspaceId,
        name: actor.workspaceName,
        slug: actor.workspaceSlug,
        isDemo: actor.isDemoWorkspace,
      },
      role: actor.role,
      permissions: permissionsFor(actor.role),
    },
    { headers: { "Cache-Control": "no-store" } },
  ),
);
