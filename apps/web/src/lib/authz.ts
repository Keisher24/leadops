import { can, type Permission, type Role } from "@leadops/domain";

/** Pure authorization decision used by pages and API routes. */
export interface Actor {
  userId: string;
  name: string;
  email: string;
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  isDemoWorkspace: boolean;
  role: Role;
}

export type AuthDecision =
  | { ok: true; actor: Actor }
  | { ok: false; status: 401 | 403; code: "unauthenticated" | "no_workspace" | "forbidden"; message: string };

export function authorize(
  input: { userId: string | null; actor: Actor | null },
  permission?: Permission,
): AuthDecision {
  if (!input.userId) return { ok: false, status: 401, code: "unauthenticated", message: "Sign in required." };
  if (!input.actor) {
    return {
      ok: false,
      status: 403,
      code: "no_workspace",
      message: "Your account is not a member of any workspace.",
    };
  }
  if (permission && !can(input.actor.role, permission)) {
    return { ok: false, status: 403, code: "forbidden", message: `Your role cannot perform ${permission}.` };
  }
  return { ok: true, actor: input.actor };
}

/**
 * CSRF defence for cookie-authenticated mutations: the request must come from our own
 * origin. Browsers always send Origin on cross-origin POSTs; Sec-Fetch-Site is a backup.
 */
export function isSameOrigin(headers: Headers, appUrl: string): boolean {
  const expected = new URL(appUrl).origin;
  const origin = headers.get("origin");
  if (origin) return origin === expected;
  const site = headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  return false;
}

/** Only allow post-login redirects to in-app relative paths (no open redirects). */
export function safeNextPath(next: string | null | undefined): string {
  if (!next?.startsWith("/app") || next.startsWith("//") || next.includes("\\")) return "/app";
  try {
    const url = new URL(next, "http://placeholder.invalid");
    if (url.origin !== "http://placeholder.invalid" || !url.pathname.startsWith("/app")) return "/app";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/app";
  }
}
