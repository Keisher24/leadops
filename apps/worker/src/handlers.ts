import {
  type Database,
  loadDeliveryForSend,
  markDeliveryAccepted,
  markDeliveryProblem,
  recordAudit,
  simulateConfirmation,
} from "@leadops/db";
import { getLeadMagnet, type JobPayload, type JobType } from "@leadops/domain";
import { RECEIPT_TTL_MS, type ReceiptSigner } from "@leadops/domain/server";
import type { MailAdapter } from "@leadops/integrations";
import { type Extractor, MockExtractor } from "@leadops/integrations";
import { enrich } from "./enrich";

export interface JobContext {
  jobId: string;
  workspaceId: string | null;
  correlationId: string;
  /** 1-based attempt number (already incremented by the claim). */
  attempt: number;
  maxAttempts: number;
  db: Database;
}

/**
 * Handler results mirror adapter outcomes. `unknown` means an external side effect may
 * have happened: the job is parked for review/reconciliation instead of retried.
 * Error strings are stored on the job, so they must be codes, never PII.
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

export interface HandlerDeps {
  extractor?: Extractor;
  mail: MailAdapter;
  receiptSigner: ReceiptSigner;
  /** Public base URL used to build the scoped guide download link. */
  appUrl: string;
  /** Per-call provider timeout; a timeout after sending becomes `needs_review`. */
  mailTimeoutMs?: number;
}

export function createHandlers(deps: HandlerDeps): HandlerRegistry {
  const extractor = deps.extractor ?? new MockExtractor({ recordCalls: false });
  return {
    "booking.confirm": async ({ bookingId }, ctx) => {
      if (!ctx.workspaceId || !(await simulateConfirmation(ctx.db, ctx.workspaceId, bookingId)))
        return { kind: "permanent", error: "booking_not_found" };
      return { kind: "success" };
    },
    "lead.enrich": (payload, ctx) => enrich(payload, ctx, extractor),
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

    /**
     * Emails the requested guide once. Idempotent: only a `queued` delivery is sent, the
     * provider idempotency key is (delivery, generation), and state changes are
     * conditional, so duplicate or stale jobs are no-ops. Never holds a transaction
     * open across the provider call.
     */
    "guide.deliver": async (payload, ctx) => {
      if (!ctx.workspaceId) return { kind: "permanent", error: "missing_workspace" };
      const d = await loadDeliveryForSend(ctx.db, ctx.workspaceId, payload.deliveryId);
      if (!d) return { kind: "permanent", error: "delivery_not_found" };
      if (d.status !== "queued") return { kind: "success" };

      const transition = {
        workspaceId: d.workspaceId,
        deliveryId: d.id,
        sendGeneration: d.sendGeneration,
        correlationId: ctx.correlationId,
      };
      const magnet = getLeadMagnet(d.artifact);
      if (!magnet) {
        await markDeliveryProblem(ctx.db, {
          ...transition,
          status: "failed",
          provider: deps.mail.name,
          errorCode: "unknown_artifact",
        });
        return { kind: "permanent", error: "unknown_artifact" };
      }

      const token = deps.receiptSigner.sign(
        d.submissionId,
        new Date(d.submittedAt.getTime() + RECEIPT_TTL_MS),
      );
      const outcome = await deps.mail.sendGuide(
        {
          workspaceId: d.workspaceId,
          action: "guide.deliver",
          idempotencyKey: `guide:${d.id}:${d.sendGeneration}`,
          timeoutMs: deps.mailTimeoutMs ?? 10_000,
          correlationId: ctx.correlationId,
        },
        {
          to: d.email,
          recipientName: d.fullName,
          guideId: magnet.id,
          downloadUrl: new URL(`/g/${token}`, deps.appUrl).toString(),
        },
      );

      switch (outcome.kind) {
        case "success":
          await markDeliveryAccepted(ctx.db, {
            ...transition,
            provider: deps.mail.name,
            providerMessageId: outcome.value.providerMessageId,
            simulated: outcome.value.simulated,
          });
          return { kind: "success" };
        case "permanent":
          await markDeliveryProblem(ctx.db, {
            ...transition,
            status: "failed",
            provider: deps.mail.name,
            errorCode: outcome.code,
          });
          return { kind: "permanent", error: outcome.code };
        case "unknown":
          await markDeliveryProblem(ctx.db, {
            ...transition,
            status: "needs_review",
            provider: deps.mail.name,
            errorCode: outcome.code,
          });
          return { kind: "unknown", error: outcome.code };
        case "retryable":
          if (ctx.attempt >= ctx.maxAttempts) {
            // Out of attempts: the job dead-letters, so make the failure visible and retryable.
            await markDeliveryProblem(ctx.db, {
              ...transition,
              status: "failed",
              provider: deps.mail.name,
              errorCode: `${outcome.code}_exhausted`,
            });
          }
          return {
            kind: "retryable",
            error: outcome.code,
            ...(outcome.retryAfterMs !== undefined && { retryAfterMs: outcome.retryAfterMs }),
          };
      }
    },
  };
}
