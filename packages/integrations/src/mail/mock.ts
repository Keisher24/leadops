import { stableId } from "../hash";
import { IdempotencyLedger } from "../idempotency";
import {
  type AdapterContext,
  type AdapterOutcome,
  permanent,
  retryable,
  runWithTimeout,
  sleep,
  success,
} from "../outcome";
import type { GuideDeliveryRequest, MailAdapter, MailDelivery } from "./port";

export type MockMailScenario = "success" | "rate_limited" | "unavailable" | "rejected" | "hang";

/**
 * Recipients on the reserved `.test` TLD can force a scenario with a plus tag,
 * e.g. `casey+mock-unavailable@example.test`. Deterministic for fixtures and E2E.
 */
const TAG_PATTERN = /\+mock-(rate_limited|unavailable|rejected|hang)@[^@]+\.test$/i;

export interface MockMailOptions {
  /** Forces scenarios in order for successive calls (then falls back to tags/success). */
  scenarios?: MockMailScenario[];
  latencyMs?: number;
  now?: () => Date;
}

export interface SentMail {
  workspaceId: string;
  idempotencyKey: string;
  request: GuideDeliveryRequest;
  delivery: MailDelivery;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class MockMailAdapter implements MailAdapter {
  readonly name = "mock-mail";
  /** Messages that were actually "sent" (exactly once per idempotency key). */
  readonly sent: SentMail[] = [];
  private readonly ledger = new IdempotencyLedger<MailDelivery>();
  private readonly queue: MockMailScenario[];

  constructor(private readonly options: MockMailOptions = {}) {
    this.queue = [...(options.scenarios ?? [])];
  }

  sendGuide(ctx: AdapterContext, request: GuideDeliveryRequest): Promise<AdapterOutcome<MailDelivery>> {
    return runWithTimeout(ctx, { sideEffect: true }, async (signal) => {
      if (!EMAIL.test(request.to)) return permanent("invalid_recipient", "recipient is not a valid email");
      if (!request.guideId) return permanent("invalid_request", "guideId is required");
      const replay = this.ledger.check(ctx, request);
      if (replay) return replay;

      const scenario = this.queue.shift() ?? this.scenarioFromAddress(request.to);
      if (this.options.latencyMs) await sleep(this.options.latencyMs, signal);
      switch (scenario) {
        case "rate_limited":
          return retryable("rate_limited", "mock provider rate limit", 5_000);
        case "unavailable":
          return retryable("provider_unavailable", "mock provider returned 503");
        case "rejected":
          return permanent("recipient_rejected", "mock provider rejected the recipient");
        case "hang":
          await sleep(ctx.timeoutMs * 10, signal);
          return permanent("unreachable", "hang scenario should have timed out");
        case "success": {
          const delivery: MailDelivery = {
            providerMessageId: stableId("mock_msg", ctx.workspaceId, ctx.idempotencyKey),
            status: "accepted",
            acceptedAt: (this.options.now?.() ?? new Date()).toISOString(),
            simulated: true,
          };
          this.ledger.record(ctx, request, delivery);
          this.sent.push({
            workspaceId: ctx.workspaceId,
            idempotencyKey: ctx.idempotencyKey,
            request,
            delivery,
          });
          return success(delivery);
        }
      }
    });
  }

  private scenarioFromAddress(to: string): MockMailScenario {
    const match = TAG_PATTERN.exec(to);
    return (match?.[1]?.toLowerCase() as MockMailScenario | undefined) ?? "success";
  }
}
