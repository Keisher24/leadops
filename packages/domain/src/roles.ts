/**
 * Workspace roles and the permission matrix. Authorization is enforced in backend
 * services using this matrix; UI visibility is a convenience, never the control.
 */
export const ROLES = ["owner", "setter", "reviewer"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "workspace.read",
  "leads.read",
  "leads.write",
  "leads.assign",
  "leads.export",
  "leads.delete",
  "calls.approve",
  "campaigns.manage",
  "policy.manage",
  "team.manage",
  "integrations.manage",
  "metrics.read",
  "outbox.read",
  "outbox.replay",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const MATRIX: Record<Role, ReadonlySet<Permission>> = {
  // Owner/admin: full control of their own workspace.
  owner: new Set(PERMISSIONS),
  // Setter: works leads; cannot change policy, team, integrations or delete data.
  setter: new Set<Permission>(["workspace.read", "leads.read", "leads.write", "metrics.read", "outbox.read"]),
  // Read-only reviewer: view synthetic demo data; no mutation or external send.
  reviewer: new Set<Permission>(["workspace.read", "leads.read", "metrics.read", "outbox.read"]),
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role].has(permission);
}

export function permissionsFor(role: Role): Permission[] {
  return PERMISSIONS.filter((p) => MATRIX[role].has(p));
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  setter: "Setter",
  reviewer: "Reviewer (read-only)",
};
