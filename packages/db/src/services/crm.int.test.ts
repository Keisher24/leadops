import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { consentEvent, contact, lead, membership } from "../schema";
import { DEMO_WORKSPACE_SLUG, ISOLATION_WORKSPACE_SLUG, seedDemoData } from "../seed";
import { createTestDb, truncateAll } from "../testing";
import { followUp } from "./booking";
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

it("records and removes permission staff were given, and never overrides an opt-out", async () => {
  const team = await db.select().from(membership);
  const a = team.find((m) => m.role === "setter");
  const other = team.find((m) => m.workspaceId !== a?.workspaceId);
  if (!a || !other) throw Error("Missing team");
  const email = "permission@example.test";
  expect(await addRows(db, a, [{ full_name: "Example", company: "Example", email }], "manual")).toBeNull();
  const added = (await queue(db, a, "", email))[0];
  if (!added) throw Error("Missing lead");
  const { id, contactId } = added.l;
  const run = (v: number, kind: string, value = "", who: typeof a = a, note = "Said yes on Monday") =>
    change(db, who, id, v, kind, value, note);
  const call = (v: number) =>
    followUp(db, a, id, v, "schedule", "2099-02-01T10:00", "America/Toronto", "Call back");
  const ledger = () =>
    db
      .select()
      .from(consentEvent)
      .where(and(eq(consentEvent.workspaceId, a.workspaceId), eq(consentEvent.contactId, contactId)))
      .orderBy(consentEvent.occurredAt);

  for (const who of [other, { ...a, role: "reviewer" as const }])
    expect(await run(1, "permit", "phone_call", who)).toBe(false);
  for (const value of ["", "guessed", "constructor"]) expect(await run(1, "permit", value)).toBe(false);
  expect(await run(1, "permit", "phone_call", a, " ")).toBe(false);
  expect(await run(1, "revoke")).toBe(false);
  expect(await ledger()).toHaveLength(0);

  // Two staff saving at once record it once.
  const both = await Promise.all([run(1, "permit", "phone_call"), run(1, "permit", "in_person")]);
  expect(both.filter(Boolean)).toHaveLength(1);
  const [grant] = await ledger();
  expect(grant).toMatchObject({ purpose: "human_follow_up", action: "grant", actorUserId: a.userId });
  expect(grant?.origin).toMatch(/^staff\.(phone_call|in_person)$/);
  expect(await run(2, "permit", "phone_call")).toBe(false);
  expect((await detail(db, a, id))?.permission).toBe(true);
  expect(await run(2, "timezone", "America/Toronto")).toBe(true);
  expect(await call(3)).toBe(true);

  expect(await run(4, "revoke")).toBe(true);
  const removed = await detail(db, a, id);
  expect(removed?.permission).toBe(false);
  expect(removed?.l.nextActionAt).toBeNull();
  expect(await call(5)).toBe(false);
  expect(await run(5, "permit", "message")).toBe(true);
  expect((await ledger()).map((e) => e.action)).toEqual(["grant", "revoke", "grant"]);

  expect(await run(6, "suppress")).toBe(true);
  expect(await run(7, "revoke")).toBe(true);
  expect(await run(8, "permit", "phone_call")).toBe(false);
  expect((await detail(db, a, id))?.permission).toBe(false);

  await db
    .update(contact)
    .set({ suppressed: false, identityConflict: true })
    .where(eq(contact.id, contactId));
  expect(await run(8, "permit", "phone_call")).toBe(false);
  const [saved] = await db.select().from(lead).where(eq(lead.id, id));
  expect(saved?.version).toBe(8);
});
