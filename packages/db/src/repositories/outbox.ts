import { JOB_TYPE_QUEUE, type JobPayload, type JobType, jobPayloadSchemas } from "@leadops/domain";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { Executor } from "../client";
import { outboxJob } from "../schema";

export type OutboxJob = typeof outboxJob.$inferSelect;

export interface EnqueueOptions<T extends JobType> {
  type: T;
  payload: JobPayload<T>;
  workspaceId?: string | null;
  correlationId: string;
  dedupeKey?: string;
  runAt?: Date;
  maxAttempts?: number;
}

/**
 * Adds a job inside the caller's transaction (transactional outbox): the job exists iff
 * the business change commits. With a dedupeKey, re-enqueueing is a no-op that returns
 * the existing job id.
 */
export async function enqueueJob<T extends JobType>(
  tx: Executor,
  options: EnqueueOptions<T>,
): Promise<string> {
  const payload = jobPayloadSchemas[options.type].parse(options.payload);
  const values = {
    workspaceId: options.workspaceId ?? null,
    queue: JOB_TYPE_QUEUE[options.type],
    type: options.type,
    payload,
    correlationId: options.correlationId,
    dedupeKey: options.dedupeKey ?? null,
    runAt: options.runAt ?? new Date(),
    ...(options.maxAttempts !== undefined && { maxAttempts: options.maxAttempts }),
  };
  const inserted = await tx
    .insert(outboxJob)
    .values(values)
    .onConflictDoNothing({
      target: [outboxJob.type, outboxJob.dedupeKey],
      where: sql`${outboxJob.dedupeKey} is not null`,
    })
    .returning({ id: outboxJob.id });
  if (inserted[0]) return inserted[0].id;
  const existing = await tx
    .select({ id: outboxJob.id })
    .from(outboxJob)
    .where(and(eq(outboxJob.type, options.type), eq(outboxJob.dedupeKey, options.dedupeKey ?? "")))
    .limit(1);
  if (!existing[0]) throw new Error("dedupe conflict without an existing job");
  return existing[0].id;
}

/**
 * Atomically claims up to `limit` due jobs using FOR UPDATE SKIP LOCKED, so concurrent
 * workers never claim the same job. Claiming increments `attempts` and sets a lease.
 */
export async function claimJobs(
  db: Executor,
  options: { workerId: string; queues: string[]; limit: number; leaseMs: number; now?: Date },
): Promise<OutboxJob[]> {
  if (options.limit <= 0 || options.queues.length === 0) return [];
  const now = options.now ?? new Date();
  const leaseUntil = new Date(now.getTime() + options.leaseMs);
  const result = await db.execute<{ id: string }>(sql`
    with due as (
      select id from ${outboxJob}
      where ${outboxJob.state} = 'pending'
        and ${outboxJob.runAt} <= ${now}
        and ${inArray(outboxJob.queue, options.queues)}
      order by ${outboxJob.runAt}, ${outboxJob.id}
      limit ${options.limit}
      for update skip locked
    )
    update ${outboxJob} j
    set state = 'running', attempts = j.attempts + 1, locked_by = ${options.workerId},
        locked_until = ${leaseUntil}, updated_at = ${now}
    from due where j.id = due.id
    returning j.id
  `);
  const ids = result.rows.map((r) => r.id);
  if (ids.length === 0) return [];
  return db.select().from(outboxJob).where(inArray(outboxJob.id, ids)).orderBy(outboxJob.runAt, outboxJob.id);
}

/** Marks a job done. Only the lease holder can complete it (guards against stale workers). */
export async function completeJob(
  db: Executor,
  jobId: string,
  workerId: string,
  now = new Date(),
): Promise<boolean> {
  const rows = await db
    .update(outboxJob)
    .set({ state: "succeeded", completedAt: now, lockedBy: null, lockedUntil: null, lastError: null })
    .where(and(eq(outboxJob.id, jobId), eq(outboxJob.state, "running"), eq(outboxJob.lockedBy, workerId)))
    .returning({ id: outboxJob.id });
  return rows.length === 1;
}

/**
 * Records a failed attempt. Retryable failures are rescheduled at `retryAt` until
 * attempts reach max_attempts; permanent failures (or exhaustion) move to `dead`.
 */
export async function failJob(
  db: Executor,
  options: { jobId: string; workerId: string; error: string; retryAt: Date | null; now?: Date },
): Promise<"retry" | "dead" | "lost_lease"> {
  const now = options.now ?? new Date();
  const lastError = options.error.slice(0, 2000);
  const exhausted = sql`${outboxJob.attempts} >= ${outboxJob.maxAttempts}`;
  const deadState = sql`'dead'::job_state`;
  const rows = await db
    .update(outboxJob)
    .set(
      options.retryAt === null
        ? { state: deadState, completedAt: now, lockedBy: null, lockedUntil: null, lastError }
        : {
            state: sql`case when ${exhausted} then ${deadState} else 'pending'::job_state end`,
            completedAt: sql`case when ${exhausted} then ${now}::timestamptz else null end`,
            runAt: options.retryAt,
            lockedBy: null,
            lockedUntil: null,
            lastError,
          },
    )
    .where(
      and(
        eq(outboxJob.id, options.jobId),
        eq(outboxJob.state, "running"),
        eq(outboxJob.lockedBy, options.workerId),
      ),
    )
    .returning({ state: outboxJob.state });
  if (!rows[0]) return "lost_lease";
  return rows[0].state === "dead" ? "dead" : "retry";
}

/**
 * Returns jobs whose lease expired (worker crashed or hung) to `pending`, or to `dead`
 * if they already used every attempt. Returns the number of recovered jobs.
 */
export async function recoverExpiredLeases(db: Executor, now = new Date()): Promise<number> {
  const rows = await db
    .update(outboxJob)
    .set({
      state: sql`case when ${outboxJob.attempts} >= ${outboxJob.maxAttempts} then 'dead'::job_state else 'pending'::job_state end`,
      completedAt: sql`case when ${outboxJob.attempts} >= ${outboxJob.maxAttempts} then ${now}::timestamptz else null end`,
      lastError: sql`coalesce(${outboxJob.lastError} || ' | ', '') || 'lease expired on ' || coalesce(${outboxJob.lockedBy}, 'unknown worker')`,
      lockedBy: null,
      lockedUntil: null,
      runAt: now,
    })
    .where(and(eq(outboxJob.state, "running"), lte(outboxJob.lockedUntil, now)))
    .returning({ id: outboxJob.id });
  return rows.length;
}

/** Puts a dead job back in the queue with a fresh attempt budget (authorized replay). */
export async function replayDeadJob(db: Executor, jobId: string, workspaceId: string): Promise<boolean> {
  const rows = await db
    .update(outboxJob)
    .set({ state: "pending", attempts: 0, runAt: new Date(), completedAt: null })
    .where(and(eq(outboxJob.id, jobId), eq(outboxJob.workspaceId, workspaceId), eq(outboxJob.state, "dead")))
    .returning({ id: outboxJob.id });
  return rows.length === 1;
}

export interface QueueStats {
  pending: number;
  running: number;
  succeeded: number;
  dead: number;
  oldestPendingAgeSeconds: number | null;
}

export async function getQueueStats(
  db: Executor,
  workspaceId: string,
  now = new Date(),
): Promise<QueueStats> {
  const rows = await db
    .select({
      state: outboxJob.state,
      count: sql<number>`count(*)::int`,
      oldest: sql<Date | null>`min(${outboxJob.createdAt})`,
    })
    .from(outboxJob)
    .where(eq(outboxJob.workspaceId, workspaceId))
    .groupBy(outboxJob.state);
  const stats: QueueStats = { pending: 0, running: 0, succeeded: 0, dead: 0, oldestPendingAgeSeconds: null };
  for (const row of rows) {
    stats[row.state] = row.count;
    if (row.state === "pending" && row.oldest) {
      stats.oldestPendingAgeSeconds = Math.max(
        0,
        Math.round((now.getTime() - new Date(row.oldest).getTime()) / 1000),
      );
    }
  }
  return stats;
}
