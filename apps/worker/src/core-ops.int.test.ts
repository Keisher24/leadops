import { randomUUID } from "node:crypto";
import {
  assess,
  change,
  countVisit,
  DEMO_CAMPAIGN_SLUG,
  DEMO_WORKSPACE_SLUG,
  exportPage,
  followUp,
  getAlerts,
  getAnalytics,
  ISOLATION_WORKSPACE_SLUG,
  importStatus,
  ingestSubmission,
  processImportChunk,
  queue,
  queueTotal,
  receiveMetaEvents,
  replayFailedJobs,
  schema,
  seedDemoData,
  stageImport,
  startImport,
  upsertHeartbeat,
} from "@leadops/db";
import { createTestDb, truncateAll } from "@leadops/db/testing";
import { EMPTY_ATTRIBUTION, JOB_QUEUES } from "@leadops/domain";
import { createReceiptSigner } from "@leadops/domain/server";
import {
  META_FIXTURE_FORM,
  META_FIXTURE_PAGE,
  MockMailAdapter,
  MockMetaLeadSource,
} from "@leadops/integrations";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Dispatcher } from "./dispatcher";
import { createHandlers } from "./handlers";

const { db, close } = createTestDb();
const {
  contact,
  consentEvent,
  delivery,
  importBatch,
  importRow,
  inboundEvent,
  lead,
  membership,
  outboxJob,
  submission,
} = schema;
type Staff = Parameters<typeof queue>[1];
let owner: Staff;
let setter: Staff;
let reviewer: Staff;
let other: Staff;
let ws = "";
const createdTimes = new Map<string, number>();

function worker(now?: () => Date) {
  return new Dispatcher({
    db,
    handlers: createHandlers({
      mail: new MockMailAdapter(),
      receiptSigner: createReceiptSigner("t".repeat(40)),
      appUrl: "http://localhost:3000",
      leadSource: new MockMetaLeadSource({
        createdTime: (id) => createdTimes.get(id) ?? Math.floor(Date.now() / 1000),
      }),
    }),
    workerId: "core-ops",
    queues: [...JOB_QUEUES],
    concurrency: 8,
    leaseMs: 60_000,
    pollIntervalMs: 50,
    ...(now && { now }),
  });
}
async function drain(now?: () => Date) {
  const w = worker(now);
  for (let i = 0; i < 300; i++) if (!(await w.tick()).claimed) return;
  throw new Error("queue did not drain");
}

beforeAll(async () => {
  await truncateAll(db);
  const { workspaces } = await seedDemoData(db, {
    password: "integration-test-password",
    leadCount: 5,
    isolationLeadCount: 3,
  });
  ws = workspaces[DEMO_WORKSPACE_SLUG] ?? "";
  const team = await db.select().from(membership);
  const find = (role: string, workspaceId: string | undefined) => {
    const m = team.find((x) => x.role === role && x.workspaceId === workspaceId);
    if (!m) throw new Error("missing member");
    return m;
  };
  owner = find("owner", ws);
  setter = find("setter", ws);
  reviewer = find("reviewer", ws);
  other = find("owner", workspaces[ISOLATION_WORKSPACE_SLUG]);
});
beforeEach(() => db.delete(outboxJob));
afterAll(close);

const meta = (leadId: string, extra: Partial<{ pageId: string; formId: string }> = {}) => ({
  leadId,
  pageId: META_FIXTURE_PAGE,
  formId: META_FIXTURE_FORM,
  createdTime: 1_790_000_000,
  ...extra,
});
const eventFor = async (leadId: string) =>
  (await db.select().from(inboundEvent).where(eq(inboundEvent.externalId, leadId)))[0];
const submissionsFor = (leadId: string) =>
  db.select().from(submission).where(eq(submission.externalId, leadId));

describe("Meta native leads", () => {
  it("creates one lead, permission and guide from 100 concurrent deliveries", async () => {
    const id = "900001100";
    const receipts = await Promise.all(
      Array.from({ length: 100 }, () => receiveMetaEvents(db, [meta(id)], "c")),
    );
    expect(receipts.filter((r) => r.accepted === 1)).toHaveLength(1);
    expect(receipts.filter((r) => r.duplicates === 1)).toHaveLength(99);
    await drain();
    const [sub, extra] = await submissionsFor(id);
    expect(extra).toBeUndefined();
    if (!sub) throw new Error("missing");
    expect(sub).toMatchObject({ source: "meta_instant_form", workspaceId: ws });
    const [row] = await queue(db, owner, "", `meta.${id}`);
    expect(row).toMatchObject({ segment: "qualified_now", permission: true });
    const grants = await db.select().from(consentEvent).where(eq(consentEvent.submissionId, sub.id));
    expect(grants.map((g) => [g.purpose, g.origin]).sort()).toEqual([
      ["guide_delivery", "meta_instant_form"],
      ["human_follow_up", "meta_instant_form"],
    ]);
    expect(await db.select().from(delivery).where(eq(delivery.submissionId, sub.id))).toMatchObject([
      { status: "accepted", simulated: true },
    ]);
    expect(JSON.stringify(await eventFor(id))).not.toContain("native.example.test");
  });

  it("does not infer permission or a budget, and records mapping gaps", async () => {
    await receiveMetaEvents(db, [meta("900002100"), meta("900003100")], "c");
    await drain();
    expect((await queue(db, owner, "", "meta.900002100"))[0]?.permission).toBe(false);
    expect((await queue(db, owner, "", "meta.900003100"))[0]?.segment).toBe("review");
    expect((await eventFor("900003100"))?.issues).toEqual(["option_unmapped:business_budget"]);
  });

  it("keeps unmapped events out of every workspace", async () => {
    const r = await receiveMetaEvents(db, [meta("900001101", { pageId: "1" })], "c");
    expect(r).toEqual({ accepted: 0, duplicates: 0, unmapped: 1 });
    expect(await eventFor("900001101")).toMatchObject({ state: "unmapped", workspaceId: null });
    expect(await db.select().from(outboxJob)).toHaveLength(0);
  });

  it("fails visibly on bad leads, and an owner can replay after an outage", async () => {
    await receiveMetaEvents(db, [meta("900004100"), meta("900005100")], "c");
    let clock = Date.now();
    for (let i = 0; i < 10; i++) {
      await drain(() => new Date(clock));
      clock += 3_600_000;
    }
    expect(await eventFor("900004100")).toMatchObject({ state: "failed", issues: ["email_invalid"] });
    expect(await eventFor("900005100")).toMatchObject({ state: "failed", issues: ["provider_unavailable"] });
    expect((await getAlerts(db, owner)).find((a) => a.code === "jobs_failed")).toMatchObject({
      count: 2,
      replayable: true,
    });
    expect(await replayFailedJobs(db, setter)).toBe(0);
    expect(await replayFailedJobs(db, other)).toBe(0);
    expect(await replayFailedJobs(db, owner)).toBe(2);
    expect((await getAlerts(db, owner)).some((a) => a.code === "jobs_failed")).toBe(false);
    expect(await submissionsFor("900004100")).toHaveLength(0);
  });

  it("a late, older event does not replace newer answers", async () => {
    const id = "900003200"; // Unknown budget, so replacing the assessment would be visible.
    createdTimes.set(id, Math.floor(Date.now() / 1000) - 86_400);
    const result = await ingestSubmission(db, {
      slug: DEMO_CAMPAIGN_SLUG,
      correlationId: "c",
      resendWindowHours: 24,
      request: {
        idempotencyKey: randomUUID(),
        formVersion: 1,
        attribution: EMPTY_ATTRIBUTION,
        answers: {
          full_name: "Morgan Meta",
          email: `meta.${id}@native.example.test`,
          company: "Newer Co",
          operating_status: "active",
          business_budget: "5000_plus",
          buy_timeline: "now_14d",
          decision_authority: "decision_maker",
          primary_goal: "launch_campaigns",
          timezone: "America/New_York",
        },
      },
    });
    if (result.kind !== "created") throw new Error(result.kind);
    await receiveMetaEvents(db, [meta(id)], "c");
    await drain();
    const [sub] = await submissionsFor(id);
    expect(sub?.leadId).toBe(result.leadId);
    const [l] = await db.select().from(lead).where(eq(lead.id, result.leadId));
    expect(l?.assessment).toMatchObject({ segment: "qualified_now", submissionId: result.submissionId });
  });
});

describe("background import", () => {
  const mapping = ["full_name", "email", "company"];
  const file = (rows: string[]) => ["full_name,email,company", ...rows].join("\n");
  async function stage(rows: string[], actor = setter) {
    const staged = await stageImport(db, actor, { csv: file(rows), mapping });
    if (!staged.ok) throw new Error(staged.error);
    return staged.id;
  }

  it("reports problems first, then imports in chunks without permission or email", async () => {
    const good = Array.from({ length: 230 }, (_, i) => `Row ${i},bulk${i}@import.example.test,Co`);
    const id = await stage([
      ...good,
      "Repeat,bulk1@import.example.test,Co",
      "Known,alex@harbor-roofing.example.test,Co",
      "Bad,nope,Co",
      "=cmd,f@import.example.test,Co",
    ]);
    expect(await importStatus(db, setter, id)).toMatchObject({
      state: "draft",
      counts: { ready: 230, duplicate: 2, invalid: 2, imported: 0 },
      problems: [
        { row: 232, message: "Same email as row 3." },
        { row: 233, message: expect.stringMatching(/Already a contact/) },
        { row: 234, message: "email is not valid." },
        { row: 235, message: expect.stringMatching(/formula/) },
      ],
    });
    expect((await queueTotal(db, owner, "", "@import.example.test")).total).toBe(0);
    expect(await Promise.all([startImport(db, setter, id), startImport(db, setter, id)])).toEqual([
      true,
      true,
    ]);
    await drain();
    expect(await importStatus(db, setter, id)).toMatchObject({
      state: "completed",
      counts: { imported: 230, ready: 0 },
    });
    expect((await queueTotal(db, owner, "", "@import.example.test")).total).toBe(230);
    expect((await queue(db, owner, "", "bulk7@import"))[0]?.permission).toBe(false);
    const left = await db
      .select()
      .from(importRow)
      .where(and(eq(importRow.importId, id), sql`${importRow.data} is not null`));
    expect(left).toHaveLength(0);
    const mail = await db.select().from(outboxJob).where(eq(outboxJob.type, "guide.deliver"));
    expect(mail).toHaveLength(0);
  });

  it("survives duplicate workers and a contact that appears after staging", async () => {
    const rows = Array.from({ length: 150 }, (_, i) => `Race ${i},race${i}@import.example.test,Co`);
    const id = await stage(rows);
    await db
      .insert(contact)
      .values({ workspaceId: ws, fullName: "First", emailNormalized: "race9@import.example.test" });
    await startImport(db, setter, id);
    await Promise.all(Array.from({ length: 4 }, () => processImportChunk(db, ws, id)));
    await drain();
    expect(await importStatus(db, setter, id)).toMatchObject({
      state: "completed",
      counts: { imported: 149, duplicate: 1, ready: 0 },
    });
    expect((await queueTotal(db, owner, "", "race")).total).toBe(149);
  });

  it("enforces role, workspace and draft expiry", async () => {
    expect((await stageImport(db, reviewer, { csv: file(["A,a@x.test,C"]), mapping })).ok).toBe(false);
    const id = await stage(["Solo,solo@import.example.test,Co"]);
    expect(await importStatus(db, other, id)).toBeNull();
    expect(await startImport(db, other, id)).toBe(false);
    expect(await startImport(db, reviewer, id)).toBe(false);
    await db
      .update(importBatch)
      .set({ createdAt: new Date(Date.now() - 2 * 86_400_000) })
      .where(eq(importBatch.id, id));
    await stage(["Next,next@import.example.test,Co"]);
    expect(await importStatus(db, setter, id)).toBeNull();
  });

  it("exports only to owners, within the workspace", async () => {
    expect(await exportPage(db, setter, null)).toEqual([]);
    const theirs = await exportPage(db, other, null);
    expect(theirs).toHaveLength(3);
    expect(theirs.every((r) => r.email.startsWith("isolated."))).toBe(true);
    const first = await exportPage(db, owner, null, 10);
    const second = await exportPage(db, owner, first.at(-1)?.id ?? null, 10);
    expect(new Set([...first, ...second].map((r) => r.id)).size).toBe(20);
  });
});

describe("analytics", () => {
  const range = { from: "2026-03-08", to: "2026-03-08" }; // 23-hour day in New York.
  async function newLead(created: string, answers: Record<string, string> = {}) {
    const [campaign] = await db.select().from(schema.campaign).where(eq(schema.campaign.workspaceId, ws));
    if (!campaign) throw new Error("campaign");
    const email = `${randomUUID()}@metrics.example.test`;
    const createdAt = new Date(created);
    const [c] = await db
      .insert(contact)
      .values({ workspaceId: ws, fullName: "Metric", emailNormalized: email, timeZone: "America/New_York" })
      .returning();
    if (!c) throw new Error("contact");
    const [l] = await db
      .insert(lead)
      .values({ workspaceId: ws, contactId: c.id, campaignId: campaign.id, source: "web_form", createdAt })
      .returning();
    if (!l) throw new Error("lead");
    await db.insert(submission).values({
      workspaceId: ws,
      leadId: l.id,
      formVersionId: campaign.formVersionId,
      source: "web_form",
      requestHash: email,
      answers: {
        operating_status: "active",
        primary_goal: "launch_campaigns",
        business_budget: "5000_plus",
        buy_timeline: "now_14d",
        decision_authority: "shared",
        ...answers,
      },
      normalized: {},
      attribution: { firstTouch: null, lastTouch: { utm_source: "news", utm_medium: "email" } },
      submittedAt: createdAt,
    });
    await assess(db, ws, l.id);
    return l.id;
  }
  const event = (leadId: string, type: string, at: string, details: Record<string, string> = {}) =>
    db.insert(schema.activity).values({
      workspaceId: ws,
      leadId,
      type,
      details,
      actorType: "user",
      actorUserId: setter.userId,
      occurredAt: new Date(at),
    });

  it("uses local days, nested rates and reports what is missing", async () => {
    const empty = await getAnalytics(db, owner, range);
    expect(empty?.cohort).toMatchObject({
      leads: 0,
      booked: { count: 0, of: 0 },
      firstContact: { p50Seconds: null },
    });

    const a = await newLead("2026-03-08T05:00:00Z"); // first minute of the local day
    const b = await newLead("2026-03-09T03:59:00Z"); // last minute, after the clock change
    await newLead("2026-03-09T04:00:00Z"); // next local day
    await newLead("2026-03-08T04:59:00Z"); // previous local day
    const low = await newLead("2026-03-08T12:00:00Z", { business_budget: "under_500" });
    await newLead("2026-03-08T12:00:00Z", { business_budget: "unsure" });
    await event(a, "no_answer", "2026-03-08T05:10:00Z", { to: "attempting_contact" });
    await event(a, "answered", "2026-03-08T06:00:00Z", { to: "contacted" });
    await event(b, "answered", "2026-03-09T04:29:00Z", { to: "contacted" });
    await event(a, "booked", "2026-03-10T15:00:00Z", { from: "contacted", to: "booked" });
    await event(a, "stage", "2026-03-12T15:00:00Z", { from: "booked", to: "attended" });
    await event(a, "stage", "2026-03-13T15:00:00Z", { from: "attended", to: "won" });
    await db.update(lead).set({ stage: "won" }).where(eq(lead.id, a));
    // `assign` also stores `to`; it must never be read as a stage.
    await event(low, "assign", "2026-03-08T13:00:00Z", { to: "booked" });
    await db.insert(schema.campaignVisit).values({
      workspaceId: ws,
      campaignId:
        (await db.select().from(schema.campaign).where(eq(schema.campaign.workspaceId, ws)))[0]?.id ?? "",
      day: "2026-03-08",
      visits: 40,
    });

    const r = await getAnalytics(db, reviewer, range);
    expect(r?.cohort).toMatchObject({
      leads: 4,
      qualified: { count: 2, of: 3 },
      booked: { count: 1, of: 2 },
      attended: { count: 1, of: 1 },
      won: { count: 1, of: 1 },
      wonTotal: 1,
      firstContact: { measured: 2, missing: 2, p50Seconds: 1200 },
      byDay: [{ day: "2026-03-08", leads: 4 }],
      bySource: [{ source: "news / email", leads: 4, qualified: 2, booked: 1, won: 1 }],
    });
    expect(r?.visits).toEqual({ visits: 40, submissions: 4 });
    // Activity counts by event time: the booking and win happened on later days.
    expect(r?.activity).toEqual({ contactAttempts: 2, bookings: 0, won: 0 });
    expect((await getAnalytics(db, owner, { from: "2026-03-10", to: "2026-03-13" }))?.activity).toEqual({
      contactAttempts: 0,
      bookings: 1,
      won: 1,
    });
  });

  it("applies assignee filters, isolates workspaces and rejects bad input", async () => {
    expect((await getAnalytics(db, owner, { ...range, assignee: setter.userId }))?.cohort.leads).toBe(0);
    expect(await getAnalytics(db, owner, { ...range, assignee: "none" })).toMatchObject({
      cohort: { leads: 4 },
      visits: null,
    });
    expect((await getAnalytics(db, other, range))?.cohort.leads).toBe(0);
    for (const bad of [
      { from: "2026-02-30", to: "2026-03-01" },
      { from: "2026-03-02", to: "2026-03-01" },
      { from: "2020-01-01", to: "2026-01-01" },
      { ...range, campaignId: "x' or 1=1" },
    ])
      expect(await getAnalytics(db, owner, bad)).toBeNull();
  });

  it("counts a real no-answer from the setter workflow", async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const before = await getAnalytics(db, owner, { from: today, to: today });
    const [row] = await queue(db, owner, "", "alex@harbor");
    if (!row?.c.timeZone) throw new Error("alex");
    expect(
      await followUp(db, setter, row.l.id, row.l.version, "no_answer", "", row.c.timeZone, "Rang out"),
    ).toBe(true);
    const after = await getAnalytics(db, owner, { from: today, to: today });
    expect((after?.activity.contactAttempts ?? 0) - (before?.activity.contactAttempts ?? 0)).toBe(1);
    expect(await change(db, reviewer, row.l.id, row.l.version + 1, "note", "", "x")).toBe(false);
  });

  it("counts visits per campaign day and ignores unknown campaigns", async () => {
    await Promise.all(Array.from({ length: 20 }, () => countVisit(db, "isolation-guide")));
    expect(await countVisit(db, "missing")).toBe(false);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const visits = (await getAnalytics(db, other, { from: today, to: today }))?.visits?.visits ?? 0;
    expect(visits).toBeGreaterThanOrEqual(20);
  });
});

it("raises and clears operational alerts", async () => {
  const codes = async (a: Staff) => (await getAlerts(db, a)).map((x) => x.code);
  await db.delete(schema.workerHeartbeat);
  expect(await codes(owner)).toContain("worker_down");
  await upsertHeartbeat(db, { workerId: "w", startedAt: new Date(), queues: [] });
  await db.insert(outboxJob).values({
    workspaceId: ws,
    queue: "system",
    type: "system.ping",
    payload: {},
    correlationId: "c",
    runAt: new Date(Date.now() - 600_000),
  });
  expect(await codes(owner)).toEqual(expect.arrayContaining(["queue_lag"]));
  expect(await codes(owner)).not.toContain("worker_down");
  expect(await codes(other)).not.toContain("queue_lag");
});
