import { describe, expect, it } from "vitest";
import { type Actor, authorize, isSameOrigin, safeNextPath } from "./authz";

const actor = (role: Actor["role"]): Actor => ({
  userId: "u1",
  name: "U",
  email: "u@example.test",
  workspaceId: "w1",
  workspaceName: "W",
  workspaceSlug: "w",
  isDemoWorkspace: true,
  role,
});

describe("authorize", () => {
  it("returns 401 without a session and 403 without a workspace", () => {
    expect(authorize({ userId: null, actor: null })).toMatchObject({ ok: false, status: 401 });
    expect(authorize({ userId: "u1", actor: null })).toMatchObject({
      ok: false,
      status: 403,
      code: "no_workspace",
    });
  });

  it("enforces the role permission matrix", () => {
    expect(authorize({ userId: "u1", actor: actor("owner") }, "outbox.replay")).toMatchObject({ ok: true });
    expect(authorize({ userId: "u1", actor: actor("setter") }, "outbox.replay")).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(authorize({ userId: "u1", actor: actor("reviewer") }, "leads.write")).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(authorize({ userId: "u1", actor: actor("reviewer") }, "leads.read")).toMatchObject({ ok: true });
  });
});

describe("isSameOrigin", () => {
  const app = "http://localhost:3000";
  it("accepts matching Origin and rejects others", () => {
    expect(isSameOrigin(new Headers({ origin: "http://localhost:3000" }), app)).toBe(true);
    expect(isSameOrigin(new Headers({ origin: "https://evil.example" }), app)).toBe(false);
    expect(isSameOrigin(new Headers({ origin: "http://localhost:3000.evil.example" }), app)).toBe(false);
  });

  it("falls back to Sec-Fetch-Site and rejects requests with neither header", () => {
    expect(isSameOrigin(new Headers({ "sec-fetch-site": "same-origin" }), app)).toBe(true);
    expect(isSameOrigin(new Headers({ "sec-fetch-site": "cross-site" }), app)).toBe(false);
    expect(isSameOrigin(new Headers(), app)).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("keeps in-app paths", () => {
    expect(safeNextPath("/app")).toBe("/app");
    expect(safeNextPath("/app/leads?view=hot")).toBe("/app/leads?view=hot");
  });

  it("rejects external, protocol-relative and non-app targets", () => {
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "/login",
      "/apparently/../../x",
      null,
      "",
    ]) {
      const result = safeNextPath(bad);
      expect(result.startsWith("/app")).toBe(true);
      expect(result).not.toContain("evil");
    }
  });
});
