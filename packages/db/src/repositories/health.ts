import { desc, sql } from "drizzle-orm";
import type { Executor } from "../client";
import { workerHeartbeat } from "../schema";

export async function pingDatabase(db: Executor): Promise<boolean> {
  try {
    await db.execute(sql`select 1`);
    return true;
  } catch {
    return false;
  }
}

export async function upsertHeartbeat(
  db: Executor,
  heartbeat: { workerId: string; startedAt: Date; queues: string[]; now?: Date },
): Promise<void> {
  const now = heartbeat.now ?? new Date();
  await db
    .insert(workerHeartbeat)
    .values({
      workerId: heartbeat.workerId,
      startedAt: heartbeat.startedAt,
      lastSeenAt: now,
      queues: heartbeat.queues,
    })
    .onConflictDoUpdate({
      target: workerHeartbeat.workerId,
      set: { lastSeenAt: now, queues: heartbeat.queues },
    });
}

export async function removeHeartbeat(db: Executor, workerId: string): Promise<void> {
  await db.execute(sql`delete from ${workerHeartbeat} where ${workerHeartbeat.workerId} = ${workerId}`);
}

export interface WorkerStatus {
  activeWorkers: number;
  lastSeenAt: Date | null;
}

/** Workers seen within `staleAfterMs` count as active. */
export async function getWorkerStatus(
  db: Executor,
  staleAfterMs: number,
  now = new Date(),
): Promise<WorkerStatus> {
  const rows = await db
    .select({ lastSeenAt: workerHeartbeat.lastSeenAt })
    .from(workerHeartbeat)
    .orderBy(desc(workerHeartbeat.lastSeenAt))
    .limit(50);
  const cutoff = now.getTime() - staleAfterMs;
  return {
    activeWorkers: rows.filter((r) => r.lastSeenAt.getTime() >= cutoff).length,
    lastSeenAt: rows[0]?.lastSeenAt ?? null,
  };
}
