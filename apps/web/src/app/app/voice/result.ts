import type { VoiceCall } from "@leadops/db";
import { CALL_OUTCOME_LABELS, CALL_STATUS_LABELS } from "@leadops/domain";

/** The result once there is one, otherwise where the call is up to. */
export const callResult = (call: Pick<VoiceCall, "status" | "outcome">) =>
  call.status === "completed" && call.outcome
    ? CALL_OUTCOME_LABELS[call.outcome]
    : CALL_STATUS_LABELS[call.status];

/** 95 seconds as "1:35". */
export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
