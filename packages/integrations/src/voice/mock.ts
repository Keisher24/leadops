import { stableId } from "../hash";
import { IdempotencyLedger } from "../idempotency";
import {
  type AdapterContext,
  type AdapterOutcome,
  permanent,
  runWithTimeout,
  success,
  unknown,
} from "../outcome";
import type { StartCallRequest, StartedCall, VoiceAdapter } from "./port";
import { getScenario } from "./scenarios";

/** Phone simulator. Nothing is dialled: the chosen practice lead decides who picks up. */
export class MockVoiceAdapter implements VoiceAdapter {
  readonly name = "mock-voice";
  readonly simulated = true;
  /** Calls "placed", for asserting that nothing was dialled twice. */
  readonly placed: string[] = [];
  private readonly ledger = new IdempotencyLedger<StartedCall>();
  private readonly calls = new Map<string, StartedCall>();

  startCall(ctx: AdapterContext, request: StartCallRequest): Promise<AdapterOutcome<StartedCall>> {
    return runWithTimeout(ctx, { sideEffect: true }, async () => {
      const replay = this.ledger.check(ctx, request);
      if (replay) return replay;
      if (!/^\+[1-9]\d{6,14}$/.test(request.to)) return permanent("invalid_number", "not an E.164 number");
      const line = getScenario(request.scenario).line;
      if (line === "provider_error") return permanent("provider_rejected", "simulated provider rejection");
      this.placed.push(request.callId);
      const call: StartedCall = {
        providerCallId: stableId("mock_call", ctx.workspaceId, ctx.idempotencyKey),
        pickup: line === "lost" ? "answered" : line,
        simulated: true,
      };
      this.ledger.record(ctx, request, call);
      if (line === "lost") return unknown("timeout", "simulated: no answer from the provider");
      this.calls.set(`${ctx.workspaceId}:${request.callId}`, call);
      return success(call);
    });
  }

  getCall(ctx: AdapterContext, callId: string): Promise<AdapterOutcome<StartedCall>> {
    return runWithTimeout(ctx, { sideEffect: false }, async () => {
      const call = this.calls.get(`${ctx.workspaceId}:${callId}`);
      return call ? success(call) : permanent("not_found", "call not found in this workspace");
    });
  }
}
