import "server-only";
import type { Permission } from "@leadops/domain";
import { NextResponse } from "next/server";
import { type Actor, isSameOrigin } from "../authz";
import { authorizeRequest } from "./actor";
import { env } from "./env";

export function apiError(status: number, code: string, message: string) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Wraps a route handler with authentication, permission checks and (for mutations) a
 * same-origin check. Handlers receive the server-derived actor.
 */
export function withActor<Ctx = unknown>(
  options: { permission?: Permission; mutation?: boolean },
  handler: (request: Request, actor: Actor, ctx: Ctx) => Promise<Response>,
) {
  return async (request: Request, ctx: Ctx): Promise<Response> => {
    if (options.mutation && !isSameOrigin(request.headers, env().APP_URL)) {
      return apiError(403, "bad_origin", "Cross-origin request rejected.");
    }
    const decision = await authorizeRequest(options.permission);
    if (!decision.ok) return apiError(decision.status, decision.code, decision.message);
    return handler(request, decision.actor, ctx);
  };
}
