import {
  type Database,
  failMetaEvent,
  ingestMetaLead,
  loadDeliveryForSend,
  loadMetaEvent,
  markDeliveryAccepted,
  markDeliveryProblem,
  processImportChunk,
  recordAudit,
  simulateConfirmation,
} from "@leadops/db";
import { getLeadMagnet, type JobPayload, type JobType } from "@leadops/domain";
import { RECEIPT_TTL_MS, type ReceiptSigner } from "@leadops/domain/server";
import type { LeadSource, MailAdapter } from "@leadops/integrations";
import {
  type Extractor,
  MockExtractor,
  MockMetaLeadSource,
  MockVoiceAdapter,
  ScriptedCaller,
} from "@leadops/integrations";
import { enrich } from "./enrich";
import { placeCall, type VoiceDeps } from "./voice-call";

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
  /** Defaults to synthetic fixtures. */
  leadSource?: LeadSource;
  mail: MailAdapter;
  /** Defaults to the simulator and the fixed script. */
  voice?: Partial<VoiceDeps>;
  receiptSigner: ReceiptSigner;
  /** Public base URL used to build the scoped guide download link. */
  appUrl: string;
  /** Per-call provider timeout; a timeout after sending becomes `needs_review`. */
  mailTimeoutMs?: number;
}

export function createHandlers(deps: HandlerDeps): HandlerRegistry {
  const extractor = deps.extractor ?? new MockExtractor({ recordCalls: false });
  const leadSource = deps.leadSource ?? new MockMetaLeadSource();
  const voice: VoiceDeps = { voice: new MockVoiceAdapter(), caller: new ScriptedCaller(), ...deps.voice };
  return {
    "voice.call": (payload, ctx) => placeCall(payload, ctx, voice),
    "import.process": async ({ importId }, ctx) => {
      if (!ctx.workspaceId || !(await processImportChunk(ctx.db, ctx.workspaceId, importId)))
        return { kind: "permanent", error: "import_not_found" };
      return { kind: "success" };
    },
    /** Fetches outside any transaction, then records the lead and settles the event together. */
    "meta.ingest": async ({ eventId }, ctx) => {
      const { workspaceId, db } = ctx;
      const event = workspaceId ? await loadMetaEvent(db, workspaceId, eventId) : null;
      if (!workspaceId || !event) return { kind: "permanent", error: "event_not_found" };
      if (event.state === "processed") return { kind: "success" };
      const outcome = await leadSource.fetchLead(
        {
          workspaceId,
          action: "meta.ingest",
          idempotencyKey: `meta:${event.externalId}`,
          timeoutMs: 10_000,
          correlationId: ctx.correlationId,
        },
        { leadId: event.externalId },
      );
      if (outcome.kind !== "success") {
        // Reading a lead has no side effect, so an uncertain outcome is safe to retry.
        const retry = outcome.kind !== "permanent";
        if (!retry || ctx.attempt >= ctx.maxAttempts)
          await failMetaEvent(db, workspaceId, eventId, outcome.code);
        return retry
          ? {
              kind: "retryable",
              error: outcome.code,
              ...(outcome.kind === "retryable" &&
                outcome.retryAfterMs !== undefined && { retryAfterMs: outcome.retryAfterMs }),
            }
          : { kind: "permanent", error: outcome.code };
      }
      const result = await ingestMetaLead(db, {
        workspaceId,
        eventId,
        fetched: outcome.value,
        correlationId: ctx.correlationId,
      });
      if (result.ok) return { kind: "success" };
      await failMetaEvent(db, workspaceId, eventId, result.error);
      return { kind: "permanent", error: result.error };
    },
    "booking.confirm": async ({ bookingId }, ctx) => {
      if (!ctx.workspaceId) return { kind: "permanent", error: "booking_not_found" };
      // A missing booking was released when its lead was lost, so there is nothing to confirm.
      await simulateConfirmation(ctx.db, ctx.workspaceId, bookingId);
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
