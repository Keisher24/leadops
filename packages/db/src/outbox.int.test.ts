import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  claimJobs,
  completeJob,
  enqueueJob,
  failJob,
  getQueueStats,
  recoverExpiredLeases,
  replayDeadJob,
} from "./repositories/outbox";
import { outboxJob, workspace } from "./schema";
import { createTestDb, truncateAll } from "./testing";

const { db, close } = createTestDb();
afterAll(close);
let wsId = "";
beforeEach(async () => {
  await truncateAll(db);
  const [ws] = await db.insert(workspace).values({ slug: "w", name: "W" }).returning();
  wsId = ws?.id ?? "";
});

const ping = (extra: { dedupeKey?: string; maxAttempts?: number } = {}) => ({
  type: "system.ping" as const,
  payload: {},
  workspaceId: wsId,
  correlationId: "corr",
  ...extra,
});

describe("transactional outbox", () => {
  it("only persists a job when the surrounding transaction commits", async () => {
    await db
      .transaction(async (tx) => {
        await enqueueJob(tx, ping());
        throw new Error("rollback");
      })
      .catch(() => {});
    expect(await db.select().from(outboxJob)).toHaveLength(0);
    await db.transaction((tx) => enqueueJob(tx, ping()));
    expect(await db.select().from(outboxJob)).toHaveLength(1);
  });

  it("dedupes by (type, dedupe key) and returns the existing job id", async () => {
    const a = await enqueueJob(db, ping({ dedupeKey: "lead-1" }));
    const b = await enqueueJob(db, ping({ dedupeKey: "lead-1" }));
    expect(b).toBe(a);
    expect(await db.select().from(outboxJob)).toHaveLength(1);
  });

  it("rejects payloads that violate the job contract", async () => {
    await expect(
      enqueueJob(db, { ...ping(), payload: { email: "x@example.test" } as unknown as Record<string, never> }),
    ).rejects.toThrow();
  });
});

describe("claiming", () => {
  it("never hands the same job to two concurrent workers", async () => {
    for (let i = 0; i < 60; i++) await enqueueJob(db, ping());
    const claims = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        claimJobs(db, { workerId: `w${i}`, queues: ["system"], limit: 15, leaseMs: 60_000 }),
      ),
    );
    const ids = claims.flat().map((j) => j.id);
    expect(ids).toHaveLength(60);
    expect(new Set(ids).size).toBe(60);
  });

  it("makes DB-defaulted jobs claimable immediately (run_at has millisecond precision)", async () => {
    for (let i = 0; i < 20; i++) {
      await db
        .insert(outboxJob)
        .values({ queue: "system", type: "system.ping", payload: {}, correlationId: "c" });
    }
    const rows = await db.execute<{ sub_ms: number }>(
      sql`select (extract(microseconds from run_at)::int % 1000) as sub_ms from outbox_job`,
    );
    expect(rows.rows.every((r) => Number(r.sub_ms) === 0)).toBe(true);
    const claimed = await claimJobs(db, { workerId: "w", queues: ["system"], limit: 50, leaseMs: 30_000 });
    expect(claimed).toHaveLength(20);
  });

  it("skips jobs scheduled in the future and other queues", async () => {
    await enqueueJob(db, { ...ping(), runAt: new Date(Date.now() + 60_000) });
    expect(await claimJobs(db, { workerId: "w", queues: ["system"], limit: 10, leaseMs: 1000 })).toHaveLength(
      0,
    );
    await enqueueJob(db, ping());
    expect(await claimJobs(db, { workerId: "w", queues: ["email"], limit: 10, leaseMs: 1000 })).toHaveLength(
      0,
    );
  });

  it("increments attempts and sets a lease on claim", async () => {
    await enqueueJob(db, ping());
    const [job] = await claimJobs(db, { workerId: "w1", queues: ["system"], limit: 1, leaseMs: 30_000 });
    expect(job).toMatchObject({ state: "running", attempts: 1, lockedBy: "w1" });
    expect(job?.lockedUntil?.getTime()).toBeGreaterThan(Date.now());
  });
});

describe("completion, failure and recovery", () => {
  it("only lets the lease holder complete or fail a job", async () => {
    await enqueueJob(db, ping());
    const [job] = await claimJobs(db, { workerId: "w1", queues: ["system"], limit: 1, leaseMs: 30_000 });
    if (!job) throw new Error("no job");
    expect(await completeJob(db, job.id, "intruder")).toBe(false);
    expect(await failJob(db, { jobId: job.id, workerId: "intruder", error: "x", retryAt: null })).toBe(
      "lost_lease",
    );
    expect(await completeJob(db, job.id, "w1")).toBe(true);
    const [done] = await db.select().from(outboxJob).where(eq(outboxJob.id, job.id));
    expect(done).toMatchObject({ state: "succeeded", lockedBy: null, lockedUntil: null });
  });

  it("reschedules retryable failures and dead-letters after max attempts", async () => {
    await enqueueJob(db, ping({ maxAttempts: 2 }));
    const retryAt = new Date(Date.now() - 1);
    let [job] = await claimJobs(db, { workerId: "w", queues: ["system"], limit: 1, leaseMs: 30_000 });
    expect(await failJob(db, { jobId: job?.id ?? "", workerId: "w", error: "503", retryAt })).toBe("retry");
    [job] = await claimJobs(db, { workerId: "w", queues: ["system"], limit: 1, leaseMs: 30_000 });
    expect(job?.attempts).toBe(2);
    expect(await failJob(db, { jobId: job?.id ?? "", workerId: "w", error: "503 again", retryAt })).toBe(
      "dead",
    );
    const [dead] = await db.select().from(outboxJob);
    expect(dead).toMatchObject({ state: "dead", lastError: "503 again" });
  });

  it("dead-letters permanent failures immediately", async () => {
    await enqueueJob(db, ping());
    const [job] = await claimJobs(db, { workerId: "w", queues: ["system"], limit: 1, leaseMs: 30_000 });
    expect(await failJob(db, { jobId: job?.id ?? "", workerId: "w", error: "invalid", retryAt: null })).toBe(
      "dead",
    );
  });

  it("recovers jobs whose worker crashed and fences the stale worker out", async () => {
    await enqueueJob(db, ping());
    const t0 = new Date();
    const [job] = await claimJobs(db, {
      workerId: "crashed",
      queues: ["system"],
      limit: 1,
      leaseMs: 1_000,
      now: t0,
    });
    if (!job) throw new Error("no job");
    expect(await recoverExpiredLeases(db, new Date(t0.getTime() + 500))).toBe(0);
    const t1 = new Date(t0.getTime() + 1_500);
    expect(await recoverExpiredLeases(db, t1)).toBe(1);
    const [again] = await claimJobs(db, {
      workerId: "healthy",
      queues: ["system"],
      limit: 1,
      leaseMs: 30_000,
      now: t1,
    });
    expect(again).toMatchObject({ id: job.id, attempts: 2, lockedBy: "healthy" });
    expect(again?.lastError).toContain("lease expired on crashed");
    expect(await completeJob(db, job.id, "crashed")).toBe(false);
    expect(await completeJob(db, job.id, "healthy")).toBe(true);
  });

  it("dead-letters an expired lease that already used every attempt", async () => {
    await enqueueJob(db, ping({ maxAttempts: 1 }));
    const t0 = new Date();
    await claimJobs(db, { workerId: "crashed", queues: ["system"], limit: 1, leaseMs: 1_000, now: t0 });
    await recoverExpiredLeases(db, new Date(t0.getTime() + 2_000));
    const [job] = await db.select().from(outboxJob);
    expect(job?.state).toBe("dead");
  });

  it("replays dead jobs only within the owning workspace", async () => {
    await enqueueJob(db, ping());
    const [job] = await claimJobs(db, { workerId: "w", queues: ["system"], limit: 1, leaseMs: 30_000 });
    await failJob(db, { jobId: job?.id ?? "", workerId: "w", error: "bad", retryAt: null });
    const [other] = await db.insert(workspace).values({ slug: "other", name: "Other" }).returning();
    expect(await replayDeadJob(db, job?.id ?? "", other?.id ?? "")).toBe(false);
    expect(await replayDeadJob(db, job?.id ?? "", wsId)).toBe(true);
    expect(await getQueueStats(db, wsId)).toMatchObject({ pending: 1, dead: 0 });
  });
});
