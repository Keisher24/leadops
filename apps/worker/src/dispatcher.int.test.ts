import { enqueueJob, getWorkerStatus, schema, upsertHeartbeat } from "@leadops/db";
import { createTestDb, truncateAll } from "@leadops/db/testing";
import { createReceiptSigner } from "@leadops/domain/server";
import { MockMailAdapter } from "@leadops/integrations";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Dispatcher, type DispatcherOptions } from "./dispatcher";
import { createHandlers, type HandlerRegistry, type HandlerResult } from "./handlers";

const { db, close } = createTestDb();
afterAll(close);
let wsId = "";
beforeEach(async () => {
  await truncateAll(db);
  const [ws] = await db.insert(schema.workspace).values({ slug: "w", name: "W" }).returning();
  wsId = ws?.id ?? "";
});

const defaultHandlers = createHandlers({
  mail: new MockMailAdapter(),
  receiptSigner: createReceiptSigner("test-receipt-secret-".repeat(3)),
  appUrl: "http://localhost:3000",
});

function dispatcher(overrides: Partial<DispatcherOptions> = {}, results?: HandlerResult[]) {
  const queue = [...(results ?? [])];
  const handlers: HandlerRegistry = results
    ? { ...defaultHandlers, "system.ping": async () => queue.shift() ?? { kind: "success" } }
    : defaultHandlers;
  return new Dispatcher({
    db,
    handlers,
    workerId: "test-worker",
    queues: ["system"],
    concurrency: 4,
    leaseMs: 30_000,
    pollIntervalMs: 10,
    backoff: { baseMs: 1_000, rng: () => 0.5 },
    ...overrides,
  });
}

const enqueue = (maxAttempts?: number) =>
  enqueueJob(db, {
    type: "system.ping",
    payload: {},
    workspaceId: wsId,
    correlationId: "c1",
    ...(maxAttempts && { maxAttempts }),
  });

const jobs = () => db.select().from(schema.outboxJob);

describe("Dispatcher", () => {
  it("runs the ping handler end to end and writes an audit event", async () => {
    await enqueue();
    const result = await dispatcher().tick();
    expect(result).toMatchObject({ claimed: 1, succeeded: 1 });
    expect((await jobs())[0]?.state).toBe("succeeded");
    const audits = await db.select().from(schema.auditEvent);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: "system.ping.processed",
      actorType: "worker",
      correlationId: "c1",
    });
  });

  it("reschedules retryable failures with backoff, then succeeds", async () => {
    const t0 = new Date("2026-12-19T12:00:00Z");
    let now = t0;
    await db.transaction((tx) =>
      enqueueJob(tx, { type: "system.ping", payload: {}, workspaceId: wsId, correlationId: "c", runAt: t0 }),
    );
    const d = dispatcher({ now: () => now }, [
      { kind: "retryable", error: "provider 503" },
      { kind: "success" },
    ]);
    expect(await d.tick()).toMatchObject({ retried: 1 });
    const [pending] = await jobs();
    // attempt 1, base 1000ms, rng 0.5 => 500ms
    expect(pending?.runAt.toISOString()).toBe(new Date(t0.getTime() + 500).toISOString());
    expect(await d.tick()).toMatchObject({ claimed: 0 }); // not yet due
    now = new Date(t0.getTime() + 600);
    expect(await d.tick()).toMatchObject({ succeeded: 1 });
    expect((await jobs())[0]).toMatchObject({ state: "succeeded", attempts: 2 });
  });

  it("dead-letters permanent failures without retrying", async () => {
    await enqueue();
    const result = await dispatcher({}, [{ kind: "permanent", error: "invalid recipient" }]).tick();
    expect(result).toMatchObject({ dead: 1 });
    expect((await jobs())[0]).toMatchObject({ state: "dead", attempts: 1, lastError: "invalid recipient" });
  });

  it("parks unknown outcomes for review instead of repeating a possible side effect", async () => {
    await enqueue();
    await dispatcher({}, [{ kind: "unknown", error: "timeout after send" }]).tick();
    expect((await jobs())[0]).toMatchObject({ state: "dead", lastError: "needs_review: timeout after send" });
  });

  it("dead-letters jobs with an invalid payload", async () => {
    await db.insert(schema.outboxJob).values({
      workspaceId: wsId,
      queue: "system",
      type: "system.ping",
      payload: { unexpected: true },
      correlationId: "c",
    });
    await db
      .insert(schema.outboxJob)
      .values({ queue: "system", type: "system.unknown", payload: {}, correlationId: "c" });
    expect(await dispatcher().tick()).toMatchObject({ claimed: 2, dead: 2 });
    const errors = (await jobs()).map((j) => j.lastError).sort();
    expect(errors[0]).toContain("invalid system.ping payload");
    expect(errors[1]).toContain("unknown job type system.unknown");
  });

  it("treats handler exceptions as retryable and stops at max attempts", async () => {
    await enqueue(2);
    const throwing: HandlerRegistry = {
      ...defaultHandlers,
      "system.ping": async () => {
        throw new Error("boom");
      },
    };
    let now = new Date();
    const d = dispatcher({ handlers: throwing, now: () => now });
    expect(await d.tick()).toMatchObject({ retried: 1 });
    now = new Date(now.getTime() + 60_000);
    expect(await d.tick()).toMatchObject({ dead: 1 });
    expect((await jobs())[0]?.lastError).toBe("handler threw: boom");
  });

  it("claims nothing while the kill switch is off", async () => {
    await enqueue();
    expect(await dispatcher({ isEnabled: () => false }).tick()).toMatchObject({ claimed: 0 });
    expect((await jobs())[0]?.state).toBe("pending");
  });

  it("processes every job exactly once across concurrent dispatchers", async () => {
    for (let i = 0; i < 40; i++) await enqueue();
    let calls = 0;
    const counting: HandlerRegistry = {
      ...defaultHandlers,
      "system.ping": async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 5));
        return { kind: "success" };
      },
    };
    const workers = [1, 2, 3].map((n) => dispatcher({ handlers: counting, workerId: `w${n}` }));
    for (let round = 0; round < 10; round++) await Promise.all(workers.map((w) => w.tick()));
    expect(calls).toBe(40);
    expect((await jobs()).every((j) => j.state === "succeeded")).toBe(true);
  });

  it("drains in the background loop and stops gracefully", async () => {
    for (let i = 0; i < 10; i++) await enqueue();
    const d = dispatcher();
    d.start();
    for (let i = 0; i < 100; i++) {
      const pending = (await jobs()).filter((j) => j.state !== "succeeded").length;
      if (pending === 0) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    await d.stop();
    expect((await jobs()).every((j) => j.state === "succeeded")).toBe(true);
  });
});

describe("worker heartbeat", () => {
  it("reports workers seen recently as active", async () => {
    const now = new Date();
    await upsertHeartbeat(db, { workerId: "a", startedAt: now, queues: ["system"], now });
    await upsertHeartbeat(db, {
      workerId: "b",
      startedAt: now,
      queues: ["system"],
      now: new Date(now.getTime() - 120_000),
    });
    const status = await getWorkerStatus(db, 30_000, now);
    expect(status.activeWorkers).toBe(1);
    expect(status.lastSeenAt?.getTime()).toBe(now.getTime());
    await upsertHeartbeat(db, { workerId: "b", startedAt: now, queues: ["system"], now });
    expect((await getWorkerStatus(db, 30_000, now)).activeWorkers).toBe(2);
    const [row] = await db
      .select()
      .from(schema.workerHeartbeat)
      .where(eq(schema.workerHeartbeat.workerId, "b"));
    expect(row?.queues).toEqual(["system"]);
  });
});
