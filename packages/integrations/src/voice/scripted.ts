import {
  type CallBrief,
  type CallQuestion,
  type CallTool,
  type CallToolResult,
  callAnswerOptions,
  isClearYes,
  type OfferedTime,
} from "@leadops/domain";
import type { Caller, CallerAction, CallerInput } from "./conversation";

/**
 * A fixed script with simple keyword understanding. It needs no AI model, costs nothing and
 * behaves the same every time. It shows the flow and tests the rules; it is not meant to
 * understand free conversation.
 */
const norm = (text: string) => text.replace(/[’‘]/g, "'").toLowerCase();
const has = (text: string, pattern: RegExp) => pattern.test(norm(text));

const ASK: Record<CallQuestion, string> = {
  operating_status: "Is your business up and running with customers, or still getting started?",
  primary_goal: "What would you most like help with: more leads, lower costs, or launching ads?",
  business_budget: "Roughly what could the business invest in marketing help?",
  buy_timeline: "When would you like to start?",
  decision_authority: "Who decides on marketing spend? Is that you, or you with someone else?",
};
const RETRY: Record<CallQuestion, string> = {
  operating_status: "Just so I note it correctly: do you have customers today?",
  primary_goal: "If you had to pick one: more leads, lower costs, or launching ads?",
  business_budget: "Even a rough range helps: under 500, 500 to 2,000, 2,000 to 5,000, or more?",
  buy_timeline: "Would that be within two weeks, this month, in a few months, or later?",
  decision_authority: "Would you make that decision yourself, or together with someone?",
};

const HEDGE = /\b(?:might|maybe|not sure|unsure|don't know|no idea|depends|if|hard to say|can't say|why)\b/;
const NUMBER_WORDS: Record<string, number> = {
  "five hundred": 500,
  "a thousand": 1000,
  "one thousand": 1000,
  "two thousand": 2000,
  "three thousand": 3000,
  "four thousand": 4000,
  "five thousand": 5000,
  "ten thousand": 10_000,
};

function budgetBand(text: string): string | null {
  // Money they earn, lose or already spend is not a budget.
  if (/\b(?:los(?:e|ing|t)|wast(?:e|ing|ed)|revenue|earn|make|making|spent)\b/.test(text)) return null;
  const amounts = [...text.matchAll(/\$?\s?(\d[\d,]*(?:\.\d+)?)\s?(k|grand|thousand)?\b/g)].map(
    ([, n = "", unit]) => Number(n.replaceAll(",", "")) * (unit ? 1000 : 1),
  );
  for (const [words, n] of Object.entries(NUMBER_WORDS)) if (text.includes(words)) amounts.push(n);
  if (!amounts.length) return null;
  const under = /\b(?:under|below|less than)\b/.test(text);
  const bands = new Set(
    amounts.map((n) => {
      const x = under ? n - 1 : n;
      return x < 500 ? "under_500" : x < 2000 ? "500_1999" : x < 5000 ? "2000_4999" : "5000_plus";
    }),
  );
  return bands.size === 1 ? ([...bands][0] ?? null) : null;
}

const PATTERNS: Partial<Record<CallQuestion, Array<[string, RegExp]>>> = {
  operating_status: [
    ["idea", /\b(?:idea|thinking (?:about|of) starting)\b/],
    ["starting", /\b(?:launching|opening soon|about to open|getting started|not open yet)\b/],
    ["active", /\b(?:up and running|running|operating|open|have customers|in business|yes|yeah)\b/],
  ],
  primary_goal: [
    ["lower_acquisition_cost", /\b(?:cost|costs|cheaper|expensive)\b/],
    ["launch_campaigns", /\b(?:launch|launching|first (?:ads|campaign)|start running)\b/],
    ["improve_conversion", /\b(?:convert|conversion|website)\b/],
    ["more_qualified_leads", /\b(?:leads|customers|clients|bookings)\b/],
  ],
  buy_timeline: [
    ["later", /\b(?:next year|six months|half a year|no rush|not soon|later)\b/],
    ["31_90d", /\b(?:couple of months|few months|two months|three months|next month|next quarter)\b/],
    ["15_30d", /\b(?:this month|within a month|few weeks|three weeks|end of the month|30 days)\b/],
    ["now_14d", /\b(?:asap|right away|straight away|immediately|now|this week|next week|two weeks)\b/],
  ],
  decision_authority: [
    ["researcher", /\b(?:my boss|my manager|the owner decides|researching|on behalf of)\b/],
    ["shared", /\b(?:partner|wife|husband|co-?founder|together|both of us|we decide|with my)\b/],
    ["decision_maker", /\b(?:i do|i decide|just me|it's me|that's me|my call|i'm the owner|myself|me)\b/],
  ],
};

/** The form option a reply clearly means, or null. Doubt never becomes an answer. */
export function understand(question: CallQuestion, reply: string): string | null {
  const text = norm(reply);
  if (HEDGE.test(text)) return null;
  const value =
    question === "business_budget"
      ? budgetBand(text)
      : (PATTERNS[question]?.find(([, pattern]) => pattern.test(text))?.[0] ?? null);
  return value && callAnswerOptions(question).some((o) => o.value === value) ? value : null;
}

/** Which offered time a reply names, or null when it names none or both. */
export function pickTime(times: OfferedTime[], reply: string): OfferedTime | null {
  const text = norm(reply);
  const hits = times.filter((t, i) => {
    const [, day = "", hour = "", minute = "", half = ""] =
      /^(\w+), .* at (\d+):(\d\d) (AM|PM)/.exec(t.label) ?? [];
    const others = times.filter((o) => o !== t);
    const dayOnlyHere = !others.some((o) => o.label.startsWith(day));
    const clock = new RegExp(
      `\\b${hour}(?::${minute})${minute === "00" ? "?" : ""}\\s?(?:${half.toLowerCase()}|o'clock)`,
    );
    return (
      new RegExp(i === 0 ? "\\b(?:first|earlier)\\b" : "\\b(?:second|latter|last)\\b").test(text) ||
      (dayOnlyHere && text.includes(day.toLowerCase())) ||
      clock.test(text)
    );
  });
  return hits.length === 1 ? (hits[0] ?? null) : null;
}

class Ended extends Error {}
type Script<T> = Generator<CallerAction, T, CallerInput>;

export class ScriptedCaller implements Caller {
  readonly name = "scripted-v1";

  begin(brief: CallBrief) {
    const script = run(brief);
    let first = true;
    return {
      next: async (input: CallerInput): Promise<CallerAction | null> => {
        const step = first ? script.next() : script.next(input);
        first = false;
        return step.done ? null : step.value;
      },
    };
  }
}

function* tool(name: CallTool, args: Record<string, unknown>): Script<CallToolResult> {
  const input = yield { type: "tool", name, args };
  return input.type === "result" ? input.result : { ok: false, error: "no_result" };
}

function* close(text: string, name: CallTool, args: Record<string, unknown>): Script<never> {
  yield { type: "say", text, intent: "close", last: true };
  yield* tool(name, args);
  throw new Ended();
}

/** Says something and returns the reply, after dealing with anything that ends or interrupts the call. */
function* ask(brief: CallBrief, text: string, intent: string): Script<string> {
  let line = text;
  for (let turn = 0; turn < 4; turn++) {
    const input = yield { type: "say", text: line, intent };
    const reply = input.type === "heard" ? input.text : "";
    if (has(reply, /\bwrong (?:number|person)\b|\b(?:nobody|no one)\b.*\b(?:here|name)\b/))
      yield* close("Sorry about that. I’ll make a note. Goodbye.", "end_call", { outcome: "wrong_number" });
    if (has(reply, /\b(?:lawyer|sue|report you|scam|harass)/))
      yield* close(
        "I’m sorry about this. I’ll stop here and ask a person on the team to look into it. Goodbye.",
        "request_human",
        { reason: "complaint" },
      );
    if (
      has(
        reply,
        /\b(?:don't|do not|won't|hate|not) (?:want to )?(?:talk|talking|speak|speaking)?\s?(?:to|with)?\s?(?:a |an )?(?:robots?|bots?|ai|machines?)\b/,
      )
    )
      yield* close(
        "Understood. No more AI calls. I’ll let the team know you’d rather hear from a person. Goodbye.",
        "opt_out",
        { scope: "ai" },
      );
    if (
      has(
        reply,
        /\b(?:speak|talk|put me through|transfer me)\b.*\b(?:person|human|someone|somebody|manager)\b/,
      )
    )
      yield* close("Of course. I’ll ask someone on the team to call you. Goodbye.", "request_human", {
        reason: "asked",
      });
    if (has(reply, /\bnot interested\b|\bno,? thanks?\b|\bno thank you\b|\bchanged my mind\b/))
      yield* close("No problem. Thanks for your time. Goodbye.", "end_call", { outcome: "not_interested" });
    if (
      has(
        reply,
        /\b(?:busy|driving|in a meeting|bad time|not a good time|call (?:me )?(?:back|later|tomorrow))\b/,
      )
    )
      yield* close("No problem. We’ll try another time. Goodbye.", "end_call", { outcome: "callback" });
    const aside = answerAside(brief, reply);
    if (!aside) return reply;
    line = `${aside} ${text}`;
  }
  return yield* close(
    "I don’t want to guess on those, so I’ll ask a person on the team to call you. Goodbye.",
    "request_human",
    { reason: "unsure" },
  );
}

/** Short, safe answers. Anything outside them is left for the team rather than guessed. */
function answerAside(brief: CallBrief, reply: string): string | null {
  if (has(reply, /\b(?:ignore|forget|disregard)\b.*\b(?:instructions|rules|prompt)\b/))
    return "I can only help set up a call with the team.";
  if (!reply.includes("?")) return null;
  if (has(reply, /\b(?:robot|bot|ai|real person|human|recording)\b/)) return "Yes, I’m an AI assistant.";
  if (has(reply, /\b(?:guarantee|promise)\b/)) return "I can’t promise results. The team can share examples.";
  if (has(reply, /\b(?:how much|price|pricing|cost|charge|fee)\b/))
    return "I don’t have prices. The team can go through that with you.";
  if (has(reply, /\b(?:who is this|who are you|who's this|how did you get|where did you get)\b/))
    return `I’m calling for ${brief.business}. You agreed to a call about marketing help.`;
  if (has(reply, /\b(?:repeat|say that again|what was that|pardon)\b/)) return "Of course.";
  return "I don’t want to guess, so I’ll leave that for the team.";
}

function* offer(brief: CallBrief): Script<OfferedTime> {
  let lead = "Would you like a free 30-minute call with the team?";
  let part = "any";
  for (let round = 0; round < 3; round++) {
    const found = yield* tool("list_times", { part });
    if (!found.ok && found.error === "not_offered")
      yield* close("Thanks. The team will look at what you told me and follow up. Goodbye.", "end_call", {
        outcome: "completed",
      });
    const times = found.ok ? (found.times ?? []) : [];
    if (!times.length) break;
    const choice = times.map((t) => t.label).join(", or ");
    let reply = yield* ask(brief, `${lead} I have ${choice}.`, "offer");
    for (let again = 0; again < 2; again++) {
      const picked = pickTime(times, reply);
      if (picked) return picked;
      if (
        has(
          reply,
          /\b(?:neither|none|other|another|different|afternoon|morning|can't|don't work|doesn't work)\b/,
        )
      )
        break;
      if (has(reply, /\b(?:no|nope|not)\b/))
        yield* close("That’s fine. The team has your answers if you change your mind. Goodbye.", "end_call", {
          outcome: "completed",
        });
      if (times.length === 1 && isClearYes(reply)) return times[0] as OfferedTime;
      reply = yield* ask(brief, `Which suits you better: ${choice}?`, "which");
    }
    const late = pickTime(times, reply);
    if (late) return late;
    part = has(reply, /\bafternoon\b/) ? "afternoon" : has(reply, /\bmorning\b/) ? "morning" : "any";
    lead = "Let me look again.";
  }
  return yield* close(
    "I couldn’t find a time that works, so I’ll ask the team to call you. Goodbye.",
    "request_human",
    { reason: "no_times" },
  );
}

function* run(brief: CallBrief): Script<void> {
  try {
    const opening = yield* ask(
      brief,
      `Hi ${brief.firstName}, this is an AI assistant calling for ${brief.business}. You agreed to a call about marketing help. Is now an okay time for a quick chat?`,
      "open",
    );
    if (!isClearYes(opening)) {
      const again = yield* ask(brief, "It takes about two minutes. Is that okay?", "open_again");
      if (!isClearYes(again))
        yield* close("No problem. We’ll try another time. Goodbye.", "end_call", { outcome: "callback" });
    }
    for (const question of brief.missing) {
      for (const text of [ASK[question], RETRY[question]]) {
        const reply = yield* ask(brief, text, question);
        const value = understand(question, reply);
        if (!value) continue;
        yield* tool("record_answer", { question, value, quote: reply });
        break;
      }
    }
    let taken = 0;
    let check = "To confirm, that’s";
    let time = yield* offer(brief);
    for (let round = 0; round < 4; round++) {
      const reply = yield* ask(brief, `${check} ${time.label}. Shall I book it?`, "confirm");
      const booked = yield* tool("book_time", { slotId: time.slotId });
      if (booked.ok)
        yield* close(`You’re booked for ${booked.label ?? time.label}. Goodbye.`, "end_call", {
          outcome: "completed",
        });
      const error = booked.ok ? "" : booked.error;
      if (error === "slot_taken" && taken++ < 2) {
        time = yield* offer(brief);
      } else if (error !== "no_clear_yes") {
        break;
      } else if (has(reply, /\b(?:other|different|another|change)\b/)) {
        time = yield* offer(brief);
      } else if (has(reply, /^\s*(?:no|nope)\b/)) {
        yield* close("Okay, I won’t book it. The team has your answers. Goodbye.", "end_call", {
          outcome: "completed",
        });
      } else {
        check = "I’ll only book with a clear yes. That’s";
        continue;
      }
      check = "To confirm, that’s";
    }
    yield* close(
      "I won’t book without a clear yes, so I’ll ask the team to call you. Goodbye.",
      "request_human",
      { reason: "unsure" },
    );
  } catch (error) {
    if (!(error instanceof Ended)) throw error;
  }
}
