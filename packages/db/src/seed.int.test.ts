import { verifyPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listMemberships, selectMembership } from "./repositories/memberships";
import { getQueueStats } from "./repositories/outbox";
import { getWorkspaceOverview } from "./repositories/workspace";
import { account, lead, user } from "./schema";
import { DEMO_USERS, DEMO_WORKSPACE_SLUG, ISOLATION_WORKSPACE_SLUG, seedDemoData } from "./seed";
import { createTestDb, truncateAll } from "./testing";

const { db, close } = createTestDb();
const password = "integration-test-password";
let workspaces: Record<string, string> = {};

beforeAll(async () => {
  await truncateAll(db);
  const result = await seedDemoData(db, {
    password,
    leadCount: 30,
    isolationLeadCount: 4,
    anchor: new Date("2026-12-01T12:00:00Z"),
  });
  workspaces = result.workspaces;
});
afterAll(close);

const userId = async (email: string) => {
  const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
  if (!u) throw new Error(`missing ${email}`);
  return u.id;
};

describe("seedDemoData", () => {
  it("creates both synthetic workspaces and is idempotent", async () => {
    expect(Object.keys(workspaces).sort()).toEqual([DEMO_WORKSPACE_SLUG, ISOLATION_WORKSPACE_SLUG]);
    const again = await seedDemoData(db, { password, leadCount: 30 });
    expect(again.created).toBe(false);
    expect((await db.select().from(lead)).length).toBe(34);
  });

  it("stores credential passwords hashed by Better Auth, never in plain text", async () => {
    const accounts = await db.select().from(account);
    expect(accounts).toHaveLength(DEMO_USERS.length);
    for (const a of accounts) {
      expect(a.providerId).toBe("credential");
      expect(a.password).not.toContain(password);
      expect(await verifyPassword({ hash: a.password ?? "", password })).toBe(true);
    }
  });
});

describe("seeded history", () => {
  it("explains every worked lead with permitted, past staff activity that ends at its stage", async () => {
    const { rows } = await db.execute<{ stage: string; reached: string; ok: boolean }>(sql`
      select l.stage, e.reached, l.assigned_user_id is not null and e.latest <= now() and exists (
        select 1 from consent_event c where c.contact_id = l.contact_id and c.purpose = 'human_follow_up') as ok
      from lead l join lateral (
        select (array_agg(a.details->>'to' order by a.occurred_at desc))[1] as reached, max(a.occurred_at) as latest
        from activity a where a.lead_id = l.id and a.details->>'to' is not null) e on true
      where l.stage <> 'new'`);
    expect(rows.length).toBeGreaterThan(5);
    for (const row of rows) expect(row).toEqual({ stage: row.stage, reached: row.stage, ok: true });
  });
});

describe("workspace isolation", () => {
  it("gives each demo user exactly their own membership and role", async () => {
    for (const u of DEMO_USERS) {
      const memberships = await listMemberships(db, await userId(u.email));
      expect(memberships).toHaveLength(1);
      expect(memberships[0]?.role).toBe(u.role);
      expect(memberships[0]?.workspaceSlug).toBe(u.workspace);
    }
  });

  it("ignores a requested workspace the user does not belong to", async () => {
    const memberships = await listMemberships(db, await userId("setter@demo.leadops.test"));
    const chosen = selectMembership(memberships, workspaces[ISOLATION_WORKSPACE_SLUG]);
    expect(chosen?.workspaceSlug).toBe(DEMO_WORKSPACE_SLUG);
    expect(selectMembership([], workspaces[DEMO_WORKSPACE_SLUG])).toBeNull();
  });

  it("scopes overview counts to the requested workspace", async () => {
    const demo = await getWorkspaceOverview(
      db,
      workspaces[DEMO_WORKSPACE_SLUG] ?? "",
      new Date("2026-12-01T12:00:00Z"),
    );
    const iso = await getWorkspaceOverview(
      db,
      workspaces[ISOLATION_WORKSPACE_SLUG] ?? "",
      new Date("2026-12-01T12:00:00Z"),
    );
    expect(demo?.totalLeads).toBe(30);
    expect(iso?.totalLeads).toBe(4);
    expect(demo?.campaigns.map((c) => c.slug)).toEqual(["agency-guide"]);
    expect(demo?.campaigns[0]?.leadCount).toBe(30);
    expect(iso?.campaigns.map((c) => c.slug)).toEqual(["isolation-guide"]);
    expect(Object.values(demo?.leadsByStage ?? {}).reduce((a, b) => a + b, 0)).toBe(30);
    expect(demo?.leadsLast7Days).toBeGreaterThan(0);
  });

  it("returns null for an unknown workspace and zeroed stats for an empty queue", async () => {
    expect(await getWorkspaceOverview(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
    expect((await getQueueStats(db, workspaces[DEMO_WORKSPACE_SLUG] ?? "")).pending).toBeGreaterThan(0);
    expect(await getQueueStats(db, "00000000-0000-0000-0000-000000000000")).toEqual({
      pending: 0,
      running: 0,
      succeeded: 0,
      dead: 0,
      oldestPendingAgeSeconds: null,
    });
  });
});
