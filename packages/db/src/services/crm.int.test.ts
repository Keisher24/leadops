import { afterAll, beforeAll, expect, it } from "vitest";
import { membership } from "../schema";
import { DEMO_WORKSPACE_SLUG, ISOLATION_WORKSPACE_SLUG, seedDemoData } from "../seed";
import { createTestDb, truncateAll } from "../testing";
import { addRows, change, detail, queue } from "./crm";

const { db, close } = createTestDb();
beforeAll(() => truncateAll(db));
afterAll(close);
it("scopes and orders the queue, protects history and commits imports atomically", async () => {
  const { workspaces: w } = await seedDemoData(db, {
    password: "integration-test-password",
    leadCount: 30,
    isolationLeadCount: 4,
  });
  const team = await db.select().from(membership);
  const a = team.find((m) => m.role === "owner" && m.workspaceId === w[DEMO_WORKSPACE_SLUG]);
  const other = team.find((m) => m.workspaceId === w[ISOLATION_WORKSPACE_SLUG]);
  if (!a || !other) throw Error("Missing team");
  const first = await queue(db, a);
  expect(first.map((r) => +r.l.createdAt)).toEqual(first.map((r) => +r.l.createdAt).sort((a, b) => b - a));
  const top = (await queue(db, a, "hot", "Alex Demo"))[0];
  if (!top) throw Error("Missing leads");
  expect(top.segment).toBe("qualified_now");
  expect(top.permission).toBe(true);
  expect((await queue(db, a, "", "", 1)).some((r) => first.slice(0, 20).some((x) => x.l.id === r.l.id))).toBe(
    false,
  );
  const id = top.l.id;
  expect(await detail(db, other, id)).toBeUndefined();
  for (const actor of [other, { ...a, role: "reviewer" as const }])
    expect(await change(db, actor, id, 1, "stage", "contacted", "test")).toBe(false);
  expect(await change(db, a, id, 1, "stage", "booked", "test")).toBe(false);
  expect(await change(db, a, id, 1, "override", "review", "  ")).toBe(false);
  expect(await change(db, a, id, 1, "override", "review", "Verify funds")).toBe(true);
  expect(await change(db, a, id, 1, "note", "", "stale")).toBe(false);
  expect(await change(db, a, id, 2, "verify", "business_budget:under_500", "confirmed")).toBe(true);
  const updated = await detail(db, a, id);
  expect(updated?.segment).toBe("review");
  expect(updated?.l.assessment?.segment).toBe("budget_limited");
  expect(updated?.history.some((h) => h.event.note === "Verify funds")).toBe(true);
  const setter = team.find((m) => m.role === "setter" && m.workspaceId === a.workspaceId);
  if (!setter) throw Error("Missing setter");
  expect(await change(db, setter, id, 3, "assign", setter.userId, "self")).toBe(false);
  expect(await change(db, a, id, 3, "assign", other.userId, "external")).toBe(false);
  expect(await change(db, a, id, 3, "assign", setter.userId, "handoff")).toBe(true);
  expect(await change(db, setter, id, 4, "suppress", "", "opt out")).toBe(true);
  expect((await detail(db, a, id))?.permission).toBe(false);
  const row = { full_name: "Example", company: "Example", email: "m3@example.test" };
  expect(await addRows(db, a, [row, { ...row, email: top.c.emailNormalized }], "csv_import")).toBeTruthy();
  expect(await addRows(db, a, [{ ...row, company: "=2+2" }], "csv_import")).toBeTruthy();
  expect(await addRows(db, a, [row], "csv_import", true)).toBeNull();
  expect(await addRows(db, a, [row], "csv_import")).toBeNull();
  const imported = (await queue(db, a, "review", row.email))[0];
  if (!imported) throw Error("Missing import");
  expect(imported.permission).toBe(false);
  const results = await Promise.all(
    ["contacted", "nurture"].map((stage) => change(db, a, imported.l.id, 1, "stage", stage, "conversation")),
  );
  expect(results.filter(Boolean)).toHaveLength(1);
  expect((await detail(db, a, imported.l.id))?.history.filter((h) => h.event.type === "stage")).toHaveLength(
    1,
  );
});
