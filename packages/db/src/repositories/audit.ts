import type { Executor } from "../client";
import { auditEvent } from "../schema";

export interface AuditInput {
  workspaceId: string | null;
  actorType: "user" | "system" | "worker";
  actorUserId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  correlationId?: string | null;
  /** Structured, non-sensitive details only. */
  details?: Record<string, string | number | boolean | null>;
}

export async function recordAudit(db: Executor, input: AuditInput): Promise<void> {
  await db.insert(auditEvent).values({
    workspaceId: input.workspaceId,
    actorType: input.actorType,
    actorUserId: input.actorUserId ?? null,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    correlationId: input.correlationId ?? null,
    details: input.details ?? {},
  });
}
