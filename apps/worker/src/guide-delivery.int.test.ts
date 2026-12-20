import { randomUUID } from "node:crypto";
import { DEMO_CAMPAIGN_SLUG, ingestSubmission, retryDelivery, schema, seedDemoData } from "@leadops/db";
import { createTestDb, truncateAll } from "@leadops/db/testing";
import type { SubmissionRequest } from "@leadops/domain";
import { createReceiptSigner } from "@leadops/domain/server";
import { MockMailAdapter, type MockMailScenario } from "@leadops/integrations";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Dispatcher } from "./dispatcher";
import { createHandlers } from "./handlers";

const { db, close } = createTestDb();
const secret = "guide-delivery-test-secret-0123456789";
const signer = createReceiptSigner(secret);
let ownerId = "";

beforeAll(async () => {
  await truncateAll(db);
  await seedDemoData(db, { password: "integration-test-password", leadCount: 1, isolationLeadCount: 1 });
  const [owner] = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, "owner@demo.leadops.test"));
  ownerId = owner?.id ?? "";
});
afterAll(close);

let phone = 2000;
async function submit(
  email: string,
): Promise<{ submissionId: string; deliveryId: string; workspaceId: string }> {
  const request: SubmissionRequest = {
    idempotencyKey: `guide-test-${randomUUID()}`,
    formVersion: 1,
    answers: {
      full_name: "Jordan Sample",
      email,
      phone: `+1202555${phone++}`,
      company: "Sample Studio (synthetic)",
      operating_status: "active",
      business_budget: "5000_plus",
      buy_timeline: "now_14d",
      decision_authority: "decision_maker",
      primary_goal: "launch_campaigns",
      timezone: "America/Denver",
    },
    attribution: { firstTouch: null, lastTouch: null },
  };
  const result = await ingestSubmission(db, {
    slug: DEMO_CAMPAIGN_SLUG,
    request,
    correlationId: "guide-test",
    resendWindowHours: 24,
  });
  if (result.kind !== "created") throw new Error(result.kind);
  const [d] = await db
    .select()
    .from(schema.delivery)
    .where(eq(schema.delivery.submissionId, result.submissionId));
  if (!d) throw new Error("no delivery");
  return { submissionId: result.submissionId, deliveryId: d.id, workspaceId: d.workspaceId };
}

function setup(options: { scenarios?: MockMailScenario[]; timeoutMs?: number } = {}) {
  const mail = new MockMailAdapter(options.scenarios ? { scenarios: options.scenarios } : {});
  let now = new Date();
  const dispatcher = new Dispatcher({
    db,
    handlers: createHandlers({
      mail,
      receiptSigner: signer,
      appUrl: "http://localhost:3000",
      ...(options.timeoutMs !== undefined && { mailTimeoutMs: options.timeoutMs }),
    }),
    workerId: "guide-test-worker",
    queues: ["email"],
    concurrency: 4,
    leaseMs: 30_000,
    pollIntervalMs: 10,
    backoff: { baseMs: 1_000, rng: () => 0.5 },
    now: () => now,
  });
  const advance = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  return { mail, dispatcher, advance };
}

const deliveryRow = async (id: string) => {
  const [row] = await db.select().from(schema.delivery).where(eq(schema.delivery.id, id));
  return row;
};
const jobsFor = async (deliveryId: string) =>
  (await db.select().from(schema.outboxJob).where(eq(schema.outboxJob.type, "guide.deliver"))).filter(
    (j) => (j.payload as { deliveryId: string }).deliveryId === deliveryId,
  );
const activityTypes = async (deliveryId: string) => {
  const d = await deliveryRow(deliveryId);
  const rows = await db
    .select()
    .from(schema.activity)
    .where(eq(schema.activity.leadId, d?.leadId ?? ""));
  return rows.map((r) => r.type);
};

async function drain(d: Dispatcher, advance: (ms: number) => void, rounds = 12) {
  for (let i = 0; i < rounds; i++) {
    await d.tick();
    advance(10 * 60_000);
  }
}

describe("guide.deliver", () => {
  it("emails the guide once with a scoped download link and marks it accepted", async () => {
    const { submissionId, deliveryId } = await submit(`ok.${randomUUID().slice(0, 6)}@guide.example.test`);
    const { mail, dispatcher } = setup();
    expect(await dispatcher.tick()).toMatchObject({ succeeded: 1 });

    expect(mail.sent).toHaveLength(1);
    const sent = mail.sent[0];
    expect(sent?.idempotencyKey).toBe(`guide:${deliveryId}:1`);
    const link = new URL(sent?.request.downloadUrl ?? "");
    expect(link.pathname.startsWith("/g/r1.")).toBe(true);
    const verified = signer.verify(link.pathname.slice(3));
    expect(verified).toMatchObject({ ok: true, submissionId });

    expect(await deliveryRow(deliveryId)).toMatchObject({
      status: "accepted",
      provider: "mock-mail",
      simulated: true,
      lastErrorCode: null,
    });
    expect(await activityTypes(deliveryId)).toContain("guide.accepted");
    // Re-running the same delivery (duplicate job) does not send again.
    expect(await dispatcher.tick()).toMatchObject({ claimed: 0 });
  });

  it("is a no-op for a duplicate job of an already-sent delivery", async () => {
    const { deliveryId, workspaceId } = await submit(`dup.${randomUUID().slice(0, 6)}@guide.example.test`);
    const { mail, dispatcher } = setup();
    await dispatcher.tick();
    await db.insert(schema.outboxJob).values({
      workspaceId,
      queue: "email",
      type: "guide.deliver",
      payload: { deliveryId },
      correlationId: "duplicate",
      runAt: new Date(0),
    });
    expect(await dispatcher.tick()).toMatchObject({ succeeded: 1 });
    expect(mail.sent).toHaveLength(1);
  });

  it("retries transient provider errors with backoff, then succeeds", async () => {
    const { deliveryId } = await submit(`flaky.${randomUUID().slice(0, 6)}@guide.example.test`);
    const { mail, dispatcher, advance } = setup({ scenarios: ["unavailable", "rate_limited"] });
    await drain(dispatcher, advance);
    expect(mail.sent).toHaveLength(1);
    expect((await deliveryRow(deliveryId))?.status).toBe("accepted");
    const [job] = await jobsFor(deliveryId);
    expect(job).toMatchObject({ state: "succeeded", attempts: 3 });
  });

  it("marks a rejected recipient as failed without retrying", async () => {
    const { deliveryId } = await submit(`casey+mock-rejected@guide.example.test`);
    const { mail, dispatcher } = setup();
    expect(await dispatcher.tick()).toMatchObject({ dead: 1 });
    expect(mail.sent).toHaveLength(0);
    expect(await deliveryRow(deliveryId)).toMatchObject({
      status: "failed",
      lastErrorCode: "recipient_rejected",
    });
    const [job] = await jobsFor(deliveryId);
    expect(job).toMatchObject({ state: "dead", attempts: 1, lastError: "recipient_rejected" });
    expect(job?.lastError).not.toContain("@");
  });

  it("marks the delivery failed when retryable errors exhaust the attempts", async () => {
    const { deliveryId } = await submit(`down+mock-unavailable@guide.example.test`);
    const { dispatcher, advance } = setup();
    await db
      .update(schema.outboxJob)
      .set({ maxAttempts: 3 })
      .where(eq(schema.outboxJob.dedupeKey, `${deliveryId}:1`));
    await drain(dispatcher, advance);
    expect(await deliveryRow(deliveryId)).toMatchObject({
      status: "failed",
      lastErrorCode: "provider_unavailable_exhausted",
    });
    expect((await jobsFor(deliveryId))[0]).toMatchObject({ state: "dead", attempts: 3 });
  });

  it("routes a provider timeout to needs_review instead of resending", async () => {
    const { deliveryId } = await submit(`slow+mock-hang@guide.example.test`);
    const { mail, dispatcher, advance } = setup({ timeoutMs: 50 });
    await drain(dispatcher, advance, 3);
    expect(mail.sent).toHaveLength(0);
    expect(await deliveryRow(deliveryId)).toMatchObject({ status: "needs_review" });
    const [job] = await jobsFor(deliveryId);
    expect(job?.state).toBe("dead");
    expect(job?.lastError).toMatch(/^needs_review: /);
  });

  it("sends again after a manual retry with a new idempotency key", async () => {
    const { deliveryId, workspaceId } = await submit(`retry+mock-rejected@guide.example.test`);
    const first = setup();
    await first.dispatcher.tick();
    expect((await deliveryRow(deliveryId))?.status).toBe("failed");

    expect(
      await retryDelivery(db, { workspaceId, deliveryId, actorUserId: ownerId, correlationId: "manual" }),
    ).toEqual({ kind: "queued", sendGeneration: 2 });
    // The provider now accepts it (e.g. the address was fixed upstream / transient block lifted).
    const second = setup({ scenarios: ["success"] });
    expect(await second.dispatcher.tick()).toMatchObject({ succeeded: 1 });
    expect(second.mail.sent[0]?.idempotencyKey).toBe(`guide:${deliveryId}:2`);
    expect(await deliveryRow(deliveryId)).toMatchObject({ status: "accepted", sendGeneration: 2 });
    expect(await activityTypes(deliveryId)).toEqual(
      expect.arrayContaining(["guide.failed", "guide.retry_requested", "guide.accepted"]),
    );
  });

  it("always sends with the delivery's current generation, even from an older job", async () => {
    const { deliveryId, workspaceId } = await submit(`stale+mock-rejected@guide.example.test`);
    await setup().dispatcher.tick();
    await retryDelivery(db, { workspaceId, deliveryId, actorUserId: ownerId, correlationId: "manual" });
    // Bump the generation again behind the worker's back (simulates a concurrent retry).
    await db.update(schema.delivery).set({ sendGeneration: 3 }).where(eq(schema.delivery.id, deliveryId));
    const { mail, dispatcher } = setup({ scenarios: ["success"] });
    await dispatcher.tick();
    // The handler reloads the row, so the older job sends with the current generation's key
    // and its conditional write targets that generation (stale-write rejection itself is
    // covered by the repository tests).
    expect(mail.sent[0]?.idempotencyKey).toBe(`guide:${deliveryId}:3`);
    expect((await deliveryRow(deliveryId))?.status).toBe("accepted");
  });
});
