import type { AdapterContext, AdapterOutcome } from "../outcome";

/** How the line ended up, before anyone has talked. */
export type Pickup = "answered" | "no_answer" | "voicemail" | "busy";

export interface StartCallRequest {
  /** Our call id. Also the reference used to look a call up again. */
  callId: string;
  to: string;
  maxSeconds: number;
  /** Simulator only: which practice lead picks up. */
  scenario?: string | undefined;
}

export interface StartedCall {
  providerCallId: string;
  pickup: Pickup;
  simulated: boolean;
}

export interface VoiceAdapter {
  readonly name: string;
  /** True when no phone can ring. Practice runs outside calling hours need this. */
  readonly simulated: boolean;
  startCall(ctx: AdapterContext, request: StartCallRequest): Promise<AdapterOutcome<StartedCall>>;
  /** Looks up a call by our id, to settle one whose result was lost. Never dials. */
  getCall(ctx: AdapterContext, callId: string): Promise<AdapterOutcome<StartedCall>>;
}
