import { describe, expect, it } from "vitest";
import { can, isRole, PERMISSIONS, permissionsFor, ROLES } from "./roles";

describe("permission matrix", () => {
  it("grants owners every permission", () => {
    for (const p of PERMISSIONS) expect(can("owner", p)).toBe(true);
  });

  it("never lets a reviewer mutate data or trigger external actions", () => {
    const granted = permissionsFor("reviewer");
    expect(granted.every((p) => p.endsWith(".read"))).toBe(true);
    expect(can("reviewer", "leads.write")).toBe(false);
    expect(can("reviewer", "outbox.replay")).toBe(false);
  });

  it("lets setters work leads but not change policy, team, integrations or delete", () => {
    expect(can("setter", "leads.write")).toBe(true);
    for (const p of [
      "policy.manage",
      "team.manage",
      "integrations.manage",
      "leads.delete",
      "leads.export",
      "campaigns.manage",
    ] as const) {
      expect(can("setter", p)).toBe(false);
    }
  });

  it("gives every role workspace read access", () => {
    for (const r of ROLES) expect(can(r, "workspace.read")).toBe(true);
  });

  it("recognises only known roles", () => {
    expect(isRole("owner")).toBe(true);
    expect(isRole("admin")).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});
