import { can, REPLAYABLE_JOBS } from "@leadops/domain";
import { sql } from "drizzle-orm";
import type { Database } from "../client";
import { getWorkerStatus } from "../repositories/health";
import type { Staff } from "./crm";

export const ALERT_LIMITS = { workerStaleMs: 60_000, queueLagSeconds: 300 } as const;

export type AlertCode =
  "worker_down" | "queue_lag" | "jobs_failed" | "guide_failed" | "guide_uncertain" | "ai_failed";

export interface Alert {
  code: AlertCode;
  severity: "critical" | "warning";
  count: number;
  /** An owner can clear this with the safe replay action. */
  replayable: boolean;
}

/** Conditions that need a person, computed from durable state. See docs/RUNBOOK.md. */
export async function getAlerts(db: Database, a: Staff, now = new Date()): Promise<Alert[]> {
  if (!can(a.role, "outbox.read")) return [];
  const ws = a.workspaceId;
  const replayable = sql.join(
    REPLAYABLE_JOBS.map((t) => sql`${t}`),
    sql`, `,
  );
  const [worker, result] = await Promise.all([
    getWorkerStatus(db, ALERT_LIMITS.workerStaleMs, now),
    db.execute<Record<"lag" | "dead" | "guide_failed" | "guide_uncertain" | "ai", number>>(sql`select
      (select coalesce(extract(epoch from ${now}::timestamptz - min(run_at)), 0)::int from outbox_job
        where workspace_id = ${ws} and state = 'pending' and run_at <= ${now}) as lag,
      (select count(*)::int from outbox_job where workspace_id = ${ws} and state = 'dead' and type in (${replayable})) as dead,
      (select count(*)::int from delivery where workspace_id = ${ws} and status = 'failed') as guide_failed,
      (select count(*)::int from delivery where workspace_id = ${ws} and status = 'needs_review') as guide_uncertain,
      (select count(*)::int from lead where workspace_id = ${ws} and enrichment->>'status' = 'failed') as ai`),
  ]);
  const r = result.rows[0];
  const alerts: Alert[] = [];
  const add = (code: AlertCode, severity: Alert["severity"], count: number, replay = false) => {
    if (count > 0) alerts.push({ code, severity, count, replayable: replay });
  };
  add("worker_down", "critical", worker.activeWorkers ? 0 : 1);
  if (!r) return alerts;
  add("queue_lag", "critical", r.lag > ALERT_LIMITS.queueLagSeconds ? Math.round(r.lag / 60) : 0);
  add("guide_uncertain", "critical", r.guide_uncertain);
  add("jobs_failed", "warning", r.dead, true);
  add("guide_failed", "warning", r.guide_failed);
  add("ai_failed", "warning", r.ai);
  return alerts;
}
