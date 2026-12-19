import { type Database, recordAudit } from "@leadops/db";
import type { JobPayload, JobType } from "@leadops/domain";

export interface JobContext {
  jobId: string;
  workspaceId: string | null;
  correlationId: string;
  attempt: number;
  db: Database;
}

/**
 * Handler results mirror adapter outcomes. `unknown` means an external side effect may
 * have happened: the job is parked for review/reconciliation instead of retried.
 */
export type HandlerResult =
  | { kind: "success" }
  | { kind: "retryable"; error: string; retryAfterMs?: number }
  | { kind: "permanent"; error: string }
  | { kind: "unknown"; error: string };

export type JobHandler<T extends JobType> = (
  payload: JobPayload<T>,
  ctx: JobContext,
) => Promise<HandlerResult>;
export type HandlerRegistry = { [T in JobType]: JobHandler<T> };

export const defaultHandlers: HandlerRegistry = {
  "system.ping": async (payload, ctx) => {
    await recordAudit(ctx.db, {
      workspaceId: ctx.workspaceId,
      actorType: "worker",
      action: "system.ping.processed",
      targetType: "outbox_job",
      targetId: ctx.jobId,
      correlationId: ctx.correlationId,
      details: { requestedBy: payload.requestedBy ?? null, attempt: ctx.attempt },
    });
    return { kind: "success" };
  },
};
