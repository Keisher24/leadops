import { randomUUID } from "node:crypto";
import {
  assess,
  backfill,
  change,
  claimJobs,
  DEMO_CAMPAIGN_SLUG,
  ingestSubmission,
  recoverExpiredLeases,
  schema,
  seedDemoData,
} from "@leadops/db";
import { createTestDb, truncateAll } from "@leadops/db/testing";
import { createReceiptSigner } from "@leadops/domain/server";
import { MockExtractor, MockMailAdapter } from "@leadops/integrations";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, it } from "vitest";
import { Dispatcher } from "./dispatcher";
import { enrich } from "./enrich";
import { createHandlers } from "./handlers";

const { db, close } = createTestDb();
afterAll(close);
beforeEach(async () => {
  await truncateAll(db);
  await seedDemoData(db, { password: "integration-test-password", leadCount: 0, isolationLeadCount: 0 });
});
async function submit(text: string) {
  const result = await ingestSubmission(db, {
    slug: DEMO_CAMPAIGN_SLUG,
    correlationId: "demo",
    resendWindowHours: 24,
    request: {
      idempotencyKey: randomUUID(),
      formVersion: 1,
      attribution: { firstTouch: null, lastTouch: null },
      answers: {
        email: "lead@example.test",
        company: "Example",
        full_name: "Private Name",
        operating_status: "active",
        business_budget: "5000_plus",
        buy_timeline: "now_14d",
        decision_authority: "decision_maker",
        primary_goal: "launch_campaigns",
        timezone: "America/Denver",
        pain_details: text,
      },
    },
  });
  if (result.kind !== "created") throw Error(result.kind);
  const current = async () => {
    const [l] = await db.select().from(schema.lead).where(eq(schema.lead.id, result.leadId));
    if (!l) throw Error("Missing lead");
    return l;
  };
  const l = await current();
  const [actor] = await db
    .select()
    .from(schema.membership)
    .where(eq(schema.membership.workspaceId, l.workspaceId));
  if (!actor) throw Error("Missing actor");
  const ctx = {
    workspaceId: l.workspaceId,
    correlationId: "test",
    jobId: "demo",
    db,
    attempt: 1,
    maxAttempts: 3,
  };
  return { current, ctx, actor, payload: { leadId: l.id, submissionId: result.submissionId } };
}
it("uses scoped text, preserves verified values and reuses equivalent results", async () => {
  const text = "Our leads are unqualified. We lost 4 clients last month.";
  const { ctx, payload, current, actor } = await submit(text);
  const mock = new MockExtractor();
  expect((await current()).assessment?.score).toBe(80);
  expect(await enrich(payload, { ...ctx, workspaceId: randomUUID() }, mock)).toMatchObject({
    kind: "permanent",
  });
  expect(mock.calls).toHaveLength(0);
  await change(db, actor, payload.leadId, 1, "verify", "impact:no", "Confirmed");
  await change(db, actor, payload.leadId, 2, "override", "review", "Check");
  await enrich(payload, ctx, mock);
  await enrich(payload, ctx, mock);
  expect(mock.calls).toHaveLength(1);
  expect(mock.calls[0]?.answers).toEqual([{ questionId: "pain_details", label: "Current obstacle", text }]);
  expect(await current()).toMatchObject({
    assessment: { score: 90 },
    overrideSegment: "review",
    enrichment: { status: "ready" },
  });
  await submit(text);
  expect((await current()).enrichment?.status).toBe("ready");
  await assess(db, ctx.workspaceId, payload.leadId);
  expect(await db.select().from(schema.outboxJob).where(eq(schema.outboxJob.queue, "ai"))).toHaveLength(1);
});
it("ignores superseded submissions and routes a budget conflict to review", async () => {
  const first = await submit("Our leads are poor quality.");
  const latest = await submit("We have no approved budget.");
  const mock = new MockExtractor();
  await enrich(first.payload, first.ctx, mock);
  expect(mock.calls).toHaveLength(0);
  await enrich(latest.payload, latest.ctx, mock);
  expect((await latest.current()).assessment?.segment).toBe("review");
});
it("keeps rules during failure, parks invalid evidence and permits owner recovery", async () => {
  const { current, actor, payload } = await submit("We lost 6 bookings last month.");
  const extractor = new MockExtractor({
    scenarios: ["rate_limited", "malformed", "fabricated_quote", "success"],
  });
  let now = Date.now() + 5000;
  const dispatcher = new Dispatcher({
    db,
    handlers: createHandlers({
      extractor,
      mail: new MockMailAdapter(),
      receiptSigner: createReceiptSigner("synthetic-enrichment-secret-123456789"),
      appUrl: "http://localhost:3000",
    }),
    queues: ["ai"],
    workerId: "demo",
    leaseMs: 30000,
    concurrency: 1,
    pollIntervalMs: 10,
    now: () => new Date(now),
  });
  for (const status of ["retrying", "retrying", "failed"]) {
    await dispatcher.tick();
    expect(await current()).toMatchObject({
      assessment: { score: 80 },
      enrichment: { status, evidence: [] },
    });
    now += 60000;
  }
  expect(await change(db, { ...actor, role: "reviewer" }, payload.leadId, 1, "retry", "", "Retry")).toBe(
    false,
  );
  const owner = (
    await db.select().from(schema.membership).where(eq(schema.membership.workspaceId, actor.workspaceId))
  ).find((m) => m.role === "owner");
  if (!owner) throw Error("No owner");
  expect(await change(db, owner, payload.leadId, 1, "retry", "", "Retry")).toBe(true);
  await dispatcher.tick();
  expect(await current()).toMatchObject({ assessment: { score: 90 }, enrichment: { status: "ready" } });
});

it("exposes failed state after the final worker lease expires", async () => {
  const { current } = await submit("Our leads are poor quality.");
  for (let i = 1; i <= 3; i++) {
    const now = new Date(Date.now() + i * 60000);
    expect(
      await claimJobs(db, { workerId: "crashed", queues: ["ai"], limit: 1, leaseMs: 1000, now }),
    ).toHaveLength(1);
    await recoverExpiredLeases(db, new Date(now.getTime() + 2000));
  }
  expect((await current()).enrichment).toMatchObject({
    status: "failed",
    attempt: 3,
    error: "worker_unavailable",
  });
});

it("recalculates saved leads under the new rubric without dropping staff decisions", async () => {
  const { actor, current, payload, ctx } = await submit("We occasionally lose bookings.");
  await enrich(payload, ctx, new MockExtractor());
  const saved = await current();
  await change(db, actor, saved.id, saved.version, "verify", "impact:3", "Confirmed");
  const graded = await current();
  if (!graded.assessment) throw Error("Missing assessment");
  await db
    .update(schema.lead)
    .set({ assessment: { ...graded.assessment, rubricRevision: "rubric-v1", score: 80 } })
    .where(eq(schema.lead.id, saved.id));
  await backfill(db);
  expect(await current()).toMatchObject({
    assessment: { rubricRevision: "rubric-v2", score: 83 },
    verified: { impact: "3" },
  });
});
