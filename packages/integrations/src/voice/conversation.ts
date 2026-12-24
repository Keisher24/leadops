import { CALL_RULES, type CallBrief, type CallTool, type CallToolResult, isOptOut } from "@leadops/domain";

/** What the caller does next. `intent` names the question for practice leads and tests. */
export type CallerAction =
  | {
      type: "say";
      text: string;
      intent: string /** Closing line: do not wait for a reply. */;
      last?: boolean;
    }
  | { type: "tool"; name: CallTool; args: Record<string, unknown> };
export type CallerInput =
  | { type: "start" }
  | { type: "heard"; text: string }
  | { type: "result"; result: CallToolResult }
  | { type: "said" };

/** Decides what to say. A script today; a language model can implement the same contract. */
export interface Caller {
  readonly name: string;
  begin(brief: CallBrief): { next(input: CallerInput): Promise<CallerAction | null> };
}

/** The person on the other end. Null means the line dropped. */
export type Callee = (said: { text: string; intent: string }) => Promise<string | null>;

/** Where the conversation is recorded and tools run. Implementations enforce the rules. */
export interface CallDesk {
  /** False when the call must stop, for example because permission was removed. */
  record(speaker: "said" | "heard", text: string, atSecond: number): Promise<boolean>;
  tool(id: string, name: string, args: unknown, atSecond: number): Promise<CallToolResult>;
}

export type ConversationEnd = { reason: "ended" | "dropped" | "stopped" | "time_limit"; seconds: number };

export const GOODBYE = {
  optOut: "Understood. We won’t contact you again. Goodbye.",
  timeLimit: "I’m out of time for this call, so I’ll ask a person on the team to follow up. Goodbye.",
} as const;

/** Rough speaking time, so practice calls have believable lengths. */
const speaking = (text: string) => Math.max(1, Math.round(text.split(/\s+/).length / 2.6));

/**
 * Runs one conversation. The parts that must never depend on the caller live here or in the
 * desk: honouring an opt-out at once, the length limit and stopping when the desk says so.
 */
export async function converse(
  caller: Caller,
  brief: CallBrief,
  callee: Callee,
  desk: CallDesk,
): Promise<ConversationEnd> {
  const talk = caller.begin(brief);
  let seconds = 0;
  let input: CallerInput = { type: "start" };
  let tools = 0;
  const end = (reason: ConversationEnd["reason"]) => ({ reason, seconds });
  const say = async (text: string) => {
    const ok = await desk.record("said", text, seconds);
    if (ok) seconds += speaking(text);
    return ok;
  };
  for (let step = 0; step < CALL_RULES.maxTurns * 2; step++) {
    if (seconds >= CALL_RULES.maxSeconds) break;
    const action = await talk.next(input);
    if (!action) return end("ended");
    if (action.type === "tool") {
      const result = await desk.tool(`t${++tools}`, action.name, action.args, seconds);
      if (result.ok && result.ended) return end("ended");
      input = { type: "result", result };
      continue;
    }
    if (!(await say(action.text))) return end("stopped");
    if (action.last) {
      input = { type: "said" };
      continue;
    }
    const reply = await callee({ text: action.text, intent: action.intent });
    if (reply === null) return end("dropped");
    seconds += 1;
    if (!(await desk.record("heard", reply, seconds))) return end("stopped");
    seconds += speaking(reply);
    if (isOptOut(reply)) {
      // Recorded first, so nothing can happen between the request and the opt-out.
      await desk.tool(`t${++tools}`, "opt_out", { scope: "all" }, seconds);
      await say(GOODBYE.optOut);
      return end("ended");
    }
    input = { type: "heard", text: reply };
  }
  await say(GOODBYE.timeLimit);
  await desk.tool(`t${++tools}`, "request_human", { reason: "time_limit" }, seconds);
  return end("time_limit");
}
