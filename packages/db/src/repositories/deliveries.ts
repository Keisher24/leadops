import type { DeliveryStatus } from "@leadops/domain";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database, Executor } from "../client";
import { activity, campaign, contact, delivery, lead, submission } from "../schema";
import { recordAudit } from "./audit";
import { enqueueJob } from "./outbox";

export interface DeliveryForSend {
  id: string;
  workspaceId: string;
  leadId: string;
  submissionId: string;
  submittedAt: Date;
  artifact: string;
  status: DeliveryStatus;
  sendGeneration: number;
  email: string;
  fullName: string;
}

/** Loads what the worker needs to send one guide email (scoped to the job's workspace). */
export async function loadDeliveryForSend(
  db: Executor,
  workspaceId: string,
  deliveryId: string,
): Promise<DeliveryForSend | null> {
  const [row] = await db
    .select({
      id: delivery.id,
      workspaceId: delivery.workspaceId,
      leadId: delivery.leadId,
      submissionId: delivery.submissionId,
      submittedAt: submission.submittedAt,
      artifact: delivery.artifact,
      status: delivery.status,
      sendGeneration: delivery.sendGeneration,
      email: contact.emailNormalized,
      fullName: contact.fullName,
    })
    .from(delivery)
    .innerJoin(
      contact,
      and(eq(contact.workspaceId, delivery.workspaceId), eq(contact.id, delivery.contactId)),
    )
    .innerJoin(
      submission,
      and(eq(submission.workspaceId, delivery.workspaceId), eq(submission.id, delivery.submissionId)),
    )
    .where(and(eq(delivery.workspaceId, workspaceId), eq(delivery.id, deliveryId)))
    .limit(1);
  return row ?? null;
}

interface Transition {
  workspaceId: string;
  deliveryId: string;
  /** The generation the worker attempted; stale workers cannot overwrite a newer retry. */
  sendGeneration: number;
  correlationId: string;
  now?: Date;
}

/**
 * Moves a queued delivery to `accepted`. Conditional on status and generation, so a
 * duplicate or stale job is a no-op. Returns false when nothing changed.
 */
export async function markDeliveryAccepted(
  db: Executor,
  input: Transition & { provider: string; providerMessageId: string; simulated: boolean },
): Promise<boolean> {
  const now = input.now ?? new Date();
  return transition(db, input, {
    status: "accepted",
    provider: input.provider,
    providerMessageId: input.providerMessageId,
    simulated: input.simulated,
    lastErrorCode: null,
    acceptedAt: now,
    updatedAt: now,
  });
}

/** Moves a queued delivery to `failed` (permanent/exhausted) or `needs_review` (outcome unknown). */
export async function markDeliveryProblem(
  db: Executor,
  input: Transition & { status: "failed" | "needs_review"; provider: string; errorCode: string },
): Promise<boolean> {
  return transition(db, input, {
    status: input.status,
    provider: input.provider,
    lastErrorCode: input.errorCode.slice(0, 64),
    updatedAt: input.now ?? new Date(),
  });
}

async function transition(
  db: Executor,
  input: Transition,
  set: Partial<typeof delivery.$inferInsert> & { status: DeliveryStatus },
): Promise<boolean> {
  const updated = await db
    .update(delivery)
    .set(set)
    .where(
      and(
        eq(delivery.workspaceId, input.workspaceId),
        eq(delivery.id, input.deliveryId),
        eq(delivery.status, "queued"),
        eq(delivery.sendGeneration, input.sendGeneration),
      ),
    )
    .returning({ leadId: delivery.leadId, artifact: delivery.artifact });
  const row = updated[0];
  if (!row) return false;
  await db.insert(activity).values({
    workspaceId: input.workspaceId,
    leadId: row.leadId,
    type: `guide.${set.status}`,
    actorType: "worker",
    details: {
      deliveryId: input.deliveryId,
      artifact: row.artifact,
      sendGeneration: input.sendGeneration,
      ...(set.lastErrorCode ? { errorCode: set.lastErrorCode } : {}),
      ...(set.simulated !== undefined ? { simulated: set.simulated } : {}),
    },
    occurredAt: input.now ?? new Date(),
  });
  return true;
}

export type RetryDeliveryResult =
  | { kind: "queued"; sendGeneration: number }
  | { kind: "not_found" }
  | { kind: "not_retryable"; status: DeliveryStatus };

/** Statuses a person may re-send from. `needs_review` may already have been sent. */
export const RETRYABLE_DELIVERY_STATUSES: DeliveryStatus[] = ["failed", "needs_review"];

/**
 * Manually re-queues a failed or needs-review guide email. Bumps the generation (new
 * provider idempotency key), enqueues the job and records activity plus audit.
 * Runs in its own transaction. Authorization is the caller's job; this only enforces
 * the workspace scope.
 */
export function retryDelivery(
  database: Database,
  input: { workspaceId: string; deliveryId: string; actorUserId: string; correlationId: string; now?: Date },
): Promise<RetryDeliveryResult> {
  return database.transaction((tx) => retryDeliveryTx(tx, input));
}

async function retryDeliveryTx(
  db: Executor,
  input: { workspaceId: string; deliveryId: string; actorUserId: string; correlationId: string; now?: Date },
): Promise<RetryDeliveryResult> {
  const now = input.now ?? new Date();
  const [current] = await db
    .select({ status: delivery.status })
    .from(delivery)
    .where(and(eq(delivery.workspaceId, input.workspaceId), eq(delivery.id, input.deliveryId)))
    .limit(1);
  if (!current) return { kind: "not_found" };
  const [updated] = await db
    .update(delivery)
    .set({
      status: "queued",
      sendGeneration: sql`${delivery.sendGeneration} + 1`,
      lastErrorCode: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(delivery.workspaceId, input.workspaceId),
        eq(delivery.id, input.deliveryId),
        inArray(delivery.status, RETRYABLE_DELIVERY_STATUSES),
      ),
    )
    .returning({ leadId: delivery.leadId, sendGeneration: delivery.sendGeneration });
  if (!updated) return { kind: "not_retryable", status: current.status };

  await enqueueJob(db, {
    type: "guide.deliver",
    payload: { deliveryId: input.deliveryId },
    workspaceId: input.workspaceId,
    correlationId: input.correlationId,
    dedupeKey: `${input.deliveryId}:${updated.sendGeneration}`,
    runAt: now,
  });
  await db.insert(activity).values({
    workspaceId: input.workspaceId,
    leadId: updated.leadId,
    type: "guide.retry_requested",
    actorType: "user",
    actorUserId: input.actorUserId,
    details: {
      deliveryId: input.deliveryId,
      previousStatus: current.status,
      sendGeneration: updated.sendGeneration,
    },
    occurredAt: now,
  });
  await recordAudit(db, {
    workspaceId: input.workspaceId,
    actorType: "user",
    actorUserId: input.actorUserId,
    action: "delivery.retry",
    targetType: "delivery",
    targetId: input.deliveryId,
    correlationId: input.correlationId,
    details: { previousStatus: current.status, sendGeneration: updated.sendGeneration },
  });
  return { kind: "queued", sendGeneration: updated.sendGeneration };
}

export interface RecentSubmission {
  submissionId: string;
  leadId: string;
  submittedAt: Date;
  fullName: string;
  company: string | null;
  campaignName: string | null;
  identityConflict: boolean;
  delivery: {
    id: string;
    status: DeliveryStatus;
    simulated: boolean;
    lastErrorCode: string | null;
    updatedAt: Date;
  } | null;
}

/** Latest submissions in one workspace with their guide delivery state (bounded). */
export async function listRecentSubmissions(
  db: Executor,
  workspaceId: string,
  limit = 8,
): Promise<RecentSubmission[]> {
  const rows = await db
    .select({
      submissionId: submission.id,
      leadId: submission.leadId,
      submittedAt: submission.submittedAt,
      fullName: contact.fullName,
      company: contact.company,
      identityConflict: contact.identityConflict,
      campaignName: campaign.name,
      deliveryId: delivery.id,
      deliveryStatus: delivery.status,
      simulated: delivery.simulated,
      lastErrorCode: delivery.lastErrorCode,
      deliveryUpdatedAt: delivery.updatedAt,
    })
    .from(submission)
    .innerJoin(lead, and(eq(lead.workspaceId, submission.workspaceId), eq(lead.id, submission.leadId)))
    .innerJoin(contact, and(eq(contact.workspaceId, lead.workspaceId), eq(contact.id, lead.contactId)))
    .leftJoin(campaign, and(eq(campaign.workspaceId, lead.workspaceId), eq(campaign.id, lead.campaignId)))
    .leftJoin(delivery, eq(delivery.submissionId, submission.id))
    .where(eq(submission.workspaceId, workspaceId))
    .orderBy(desc(submission.submittedAt), desc(submission.id))
    .limit(Math.min(Math.max(limit, 1), 50));
  return rows.map((r) => ({
    submissionId: r.submissionId,
    leadId: r.leadId,
    submittedAt: r.submittedAt,
    fullName: r.fullName,
    company: r.company,
    campaignName: r.campaignName,
    identityConflict: r.identityConflict,
    delivery:
      r.deliveryId && r.deliveryStatus && r.deliveryUpdatedAt
        ? {
            id: r.deliveryId,
            status: r.deliveryStatus,
            simulated: r.simulated ?? false,
            lastErrorCode: r.lastErrorCode,
            updatedAt: r.deliveryUpdatedAt,
          }
        : null,
  }));
}
