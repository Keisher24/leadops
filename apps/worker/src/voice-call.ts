import {
  beginCall,
  callConnected,
  finishCall,
  parkCall,
  recordSpeech,
  releaseCall,
  runCallTool,
} from "@leadops/db";
import { CALL_RULES, type JobPayload } from "@leadops/domain";
import {
  type Callee,
  type Caller,
  converse,
  getScenario,
  practiceLead,
  type VoiceAdapter,
} from "@leadops/integrations";
import type { HandlerResult, JobContext } from "./handlers";

export interface VoiceDeps {
  voice: VoiceAdapter;
  caller: Caller;
  /** Tests replace this to interfere mid-call. */
  callee?: (scenario: string | undefined) => Callee;
  now?: () => Date;
}

/** Places one approved call and runs the conversation. No transaction is open while talking. */
export async function placeCall(
  { callId }: JobPayload<"voice.call">,
  ctx: JobContext,
  deps: VoiceDeps,
): Promise<HandlerResult> {
  const { db, workspaceId: ws } = ctx;
  if (!ws) return { kind: "permanent", error: "missing_workspace" };
  const { voice } = deps;
  const begun = await beginCall(db, ws, callId, {
    simulated: voice.simulated,
    ...(deps.now && { now: deps.now() }),
  });
  if (begun.kind === "skip") return { kind: "success" };
  if (begun.kind === "interrupted") {
    // A worker stopped mid-call. The person may have been reached, so never dial again.
    await parkCall(db, ws, callId, "interrupted");
    return { kind: "unknown", error: "call_interrupted" };
  }
  const { call, brief } = begun;
  const scenario = call.scenario ?? undefined;
  const started = await voice.startCall(
    {
      workspaceId: ws,
      action: "voice.call",
      idempotencyKey: `call:${callId}`,
      timeoutMs: 10_000,
      correlationId: ctx.correlationId,
    },
    { callId, to: call.toPhone, maxSeconds: CALL_RULES.maxSeconds, scenario },
  );
  if (started.kind === "retryable" && ctx.attempt < ctx.maxAttempts) {
    await releaseCall(db, ws, callId);
    return { kind: "retryable", error: started.code };
  }
  if (started.kind === "unknown") {
    await parkCall(db, ws, callId, started.code);
    return { kind: "unknown", error: started.code };
  }
  if (started.kind !== "success") {
    await finishCall(db, ws, callId, { fallback: "failed", seconds: 0, reason: started.code });
    return { kind: "permanent", error: started.code };
  }
  const { pickup, providerCallId } = started.value;
  await callConnected(db, ws, callId, voice.name, providerCallId);
  if (pickup !== "answered") {
    // Hang up without leaving a message.
    await finishCall(db, ws, callId, { fallback: pickup, seconds: 0 });
    return { kind: "success" };
  }
  const callee = deps.callee?.(scenario) ?? practiceLead(getScenario(scenario));
  const end = await converse(deps.caller, brief, callee, {
    record: (speaker, text, at) => recordSpeech(db, ws, callId, speaker, text, at),
    tool: (id, name, args, atSecond) => runCallTool(db, ws, callId, { id, name, args, atSecond }),
  });
  await finishCall(db, ws, callId, {
    fallback: end.reason === "dropped" ? "dropped" : end.reason === "stopped" ? "opted_out" : "completed",
    seconds: end.seconds,
    ...(end.reason === "stopped" && { reason: "permission_removed" }),
  });
  return { kind: "success" };
}
