import { z } from "zod";
import { fields } from "./crm";

/**
 * Rules for AI calls. The server enforces these; whoever drives the conversation (a
 * script today, a language model later) can only ask through the tools below.
 */
export const CALL_RULES = {
  /** Per person, across all of their leads. */
  maxAttempts: 2,
  /** Weekdays, on the lead's clock. The end hour is exclusive. */
  startHour: 9,
  endHour: 18,
  /** Per workspace. */
  maxActive: 1,
  maxPerDay: 20,
  maxSeconds: 300,
  maxTurns: 40,
} as const;

export const CALL_STATUSES = [
  "requested",
  "approved",
  "in_progress",
  "completed",
  "declined",
  "cancelled",
  /** The provider's answer was lost, so a person must settle it. Never redialled automatically. */
  "needs_review",
] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];
export const OPEN_CALL_STATUSES = ["requested", "approved", "in_progress", "needs_review"] as const;

export const CALL_STATUS_LABELS: Record<CallStatus, string> = {
  requested: "Waiting for approval",
  approved: "Approved",
  in_progress: "On the call",
  completed: "Finished",
  declined: "Declined",
  cancelled: "Cancelled",
  needs_review: "Needs a check",
};

export const CALL_OUTCOMES = [
  "booked",
  "completed",
  "callback",
  "not_interested",
  "needs_human",
  "opted_out",
  "wrong_number",
  "no_answer",
  "voicemail",
  "busy",
  "dropped",
  "failed",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const CALL_OUTCOME_LABELS: Record<CallOutcome, string> = {
  booked: "Meeting booked",
  completed: "Talked, no meeting",
  callback: "Asked for another time",
  not_interested: "Not interested",
  needs_human: "Needs a person",
  opted_out: "Asked us to stop",
  wrong_number: "Wrong number",
  no_answer: "No answer",
  voicemail: "Voicemail",
  busy: "Line busy",
  dropped: "Call dropped",
  failed: "Call failed",
};

/** Why a call cannot go ahead, in the order staff should fix them. */
export const CALL_BLOCKS = {
  suppressed: "This person asked not to be contacted.",
  identity_conflict: "Resolve the identity conflict first.",
  no_ai_permission: "They have not agreed to AI calls.",
  no_team_permission: "They have not agreed to be contacted by the team.",
  no_phone: "There is no phone number.",
  no_time_zone: "Their time zone is missing.",
  stage: "This lead is booked or closed.",
  wrong_number: "The last call reached a wrong number.",
  attempts_used: `They have already had ${CALL_RULES.maxAttempts} AI calls.`,
  open_call: "An AI call is already open for this person.",
} as const;
export type CallBlock = keyof typeof CALL_BLOCKS;
export const callBlockLabel = (code: string) =>
  Object.hasOwn(CALL_BLOCKS, code) ? CALL_BLOCKS[code as CallBlock] : code.replaceAll("_", " ");

/** Facts a call may collect. Same questions and options as the form. */
export const CALL_QUESTIONS = [
  "operating_status",
  "primary_goal",
  "business_budget",
  "buy_timeline",
  "decision_authority",
] as const;
export type CallQuestion = (typeof CALL_QUESTIONS)[number];

export function callAnswerOptions(question: CallQuestion) {
  const options = fields.find((f) => f.id === question)?.options ?? [];
  return options.filter((o) => !o.unknown && o.value !== "other");
}

const quote = z.string().trim().min(1).max(500);
/** The only things a caller can do besides talk. Every tool acts on the current lead only. */
export const callToolSchemas = {
  record_answer: z
    .object({ question: z.enum(CALL_QUESTIONS), value: z.string().max(64), quote })
    .strict()
    .refine((a) => callAnswerOptions(a.question).some((o) => o.value === a.value), "unknown option"),
  list_times: z.object({ part: z.enum(["any", "morning", "afternoon"]).default("any") }).strict(),
  book_time: z.object({ slotId: z.string().max(64) }).strict(),
  request_human: z
    .object({ reason: z.enum(["asked", "unsure", "complaint", "time_limit", "no_times"]) })
    .strict(),
  opt_out: z.object({ scope: z.enum(["all", "ai"]) }).strict(),
  end_call: z
    .object({ outcome: z.enum(["completed", "callback", "not_interested", "wrong_number"]) })
    .strict(),
} as const;
export type CallTool = keyof typeof callToolSchemas;
export const isCallTool = (name: string): name is CallTool => Object.hasOwn(callToolSchemas, name);

export type OfferedTime = { slotId: string; label: string };
export type CallToolResult =
  { ok: true; ended?: boolean; times?: OfferedTime[]; label?: string } | { ok: false; error: string };

/** Everything a caller is told about the lead. No email, phone, score or other leads. */
export type CallBrief = {
  firstName: string;
  company: string | null;
  business: string;
  timeZone: string;
  /** Questions still unanswered, in the order to ask them. */
  missing: CallQuestion[];
};

const plain = (text: string) => text.replace(/[’‘]/g, "'").toLowerCase();

const TIMED = String.raw`(?!\s+(?:me\s+|us\s+)?(?:right now|today|tonight|tomorrow|before|after|until|this (?:morning|afternoon|week)|on (?:mon|tue|wed|thu|fri|sat|sun|week)|at (?:\d|night|work)|during|while))`;
const OPT_OUT = new RegExp(
  [
    String.raw`\bstop (?:calling|contacting|phoning|ringing|bothering)\b`,
    // "Our leads don't call us back" describes their problem; it is not a request to us.
    String.raw`(?<!\b(?:they|people|leads|customers|clients|patients|who|we|most|just|usually) )\b(?:do not|don't|dont|quit) (?:ever )?(?:call|contact|phone|ring|calling)\b${TIMED}`,
    String.raw`\bnever (?:call|contact|phone|ring) (?:me|us|this|here|again)\b`,
    String.raw`\b(?:remove|delete|take) (?:me|us|my (?:number|name)|this number)\b`,
    String.raw`\bunsubscribe\b`,
    String.raw`\bopt(?:ing)? (?:me )?out\b`,
    String.raw`\blose (?:my|this) number\b`,
    String.raw`\bleave (?:me|us) alone\b`,
  ].join("|"),
);
/**
 * True when someone clearly asks us to stop. The server acts on this itself, so an opt-out
 * holds even if the caller misses it. It leans towards stopping.
 */
export const isOptOut = (text: string) => OPT_OUT.test(plain(text));

const YES =
  /\b(?:yes|yeah|yep|yup|sure|sounds good|works for me|that works|perfect|correct|please do|go ahead|book it|ok|okay|confirmed?|absolutely|definitely)\b/;
const UNSURE =
  /\?|\b(?:no|nope|nah|not|don't|dont|can't|cant|cannot|won't|wont|never|maybe|might|possibly|probably|unsure|think|guess|check|hold on|wait|later|instead|rather|actually|if|unless|but|until|depends|different|another|other)\b/;
/** A yes with no doubt in it. Anything mixed counts as not yet, so the caller has to ask again. */
export function isClearYes(text: string): boolean {
  const t = plain(text).replace(/\bno (?:problem|worries)\b/g, "");
  return YES.test(t) && !UNSURE.test(t);
}
