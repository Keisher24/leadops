import { CALL_RULES, type CallBrief, type CallToolResult } from "@leadops/domain";
import { describe, expect, it } from "vitest";
import { type Caller, converse } from "./conversation";
import { inCallingHours, nextCallingTime } from "./hours";
import { MockVoiceAdapter } from "./mock";
import { VOICE_SCENARIOS } from "./scenarios";
import { pickTime, understand } from "./scripted";

const brief: CallBrief = {
  firstName: "Avery",
  company: null,
  business: "Demo",
  timeZone: "America/Toronto",
  missing: [],
};

describe("calling hours on the lead's clock", () => {
  const next = (iso: string, zone: string) => nextCallingTime(new Date(iso), zone).toISOString();
  it("allows weekdays from 9 up to 6", () => {
    const at = (iso: string) => inCallingHours(new Date(iso), "America/Toronto");
    expect(at("2026-01-05T13:59:00Z")).toBe(false);
    expect(at("2026-01-05T14:00:00Z")).toBe(true);
    expect(at("2026-01-05T22:59:00Z")).toBe(true);
    expect(at("2026-01-05T23:00:00Z")).toBe(false);
    expect(at("2026-01-04T16:00:00Z")).toBe(false);
  });
  it("moves to the next opening, over weekends and clock changes", () => {
    expect(next("2026-01-05T15:00:00Z", "America/Toronto")).toBe("2026-01-05T15:00:00.000Z");
    expect(next("2026-01-05T08:00:00Z", "America/Toronto")).toBe("2026-01-05T14:00:00.000Z");
    expect(next("2026-01-09T23:30:00Z", "America/Toronto")).toBe("2026-01-12T14:00:00.000Z");
    // Clocks go forward on Sunday 8 March 2026.
    expect(next("2026-03-06T23:30:00Z", "America/New_York")).toBe("2026-03-09T13:00:00.000Z");
    // Late evening UTC is still the afternoon in Honolulu.
    expect(next("2026-01-06T01:00:00Z", "Pacific/Honolulu")).toBe("2026-01-06T01:00:00.000Z");
  });
});

describe("scripted understanding", () => {
  it.each([
    ["business_budget", "About $3,000", "2000_4999"],
    ["business_budget", "5k", "5000_plus"],
    ["business_budget", "under 500", "under_500"],
    ["business_budget", "between 1,000 and 4,000", null],
    ["business_budget", "might invest $5k if it works", null],
    ["business_budget", "we lose $5,000 a month", null],
    ["buy_timeline", "not until next year", "later"],
    ["decision_authority", "me and my partner", "shared"],
    ["decision_authority", "I don't know", null],
    ["operating_status", "just an idea", "idea"],
  ] as const)("%s: %j is %s", (question, reply, value) => expect(understand(question, reply)).toBe(value));

  it("picks a time only when one is clearly meant", () => {
    const times = [
      { slotId: "a", label: "Monday, January 5 at 10:00 AM EST" },
      { slotId: "b", label: "Tuesday, January 6 at 2:30 PM EST" },
    ];
    const pick = (text: string) => pickTime(times, text)?.slotId ?? null;
    expect(pick("The first one")).toBe("a");
    expect(pick("Tuesday please")).toBe("b");
    expect(pick("2:30 pm is good")).toBe("b");
    expect(pick("10 AM")).toBe("a");
    expect(pick("Monday or Tuesday, either")).toBeNull();
    expect(pick("Yes")).toBeNull();
  });
});

describe("conversation loop", () => {
  const desk = (log: string[], result: CallToolResult = { ok: true, ended: true }) => ({
    record: async (who: string, text: string) => {
      log.push(`${who}: ${text}`);
      return true;
    },
    tool: async (_id: string, name: string) => {
      log.push(`tool: ${name}`);
      return result;
    },
  });
  /** Ignores everything it hears, as a faulty model might. */
  const deaf: Caller = {
    name: "deaf",
    begin: () => ({ next: async () => ({ type: "say", text: "Please buy.", intent: "x" }) }),
  };

  it("honours an opt-out even when the caller ignores it, before anything else is said", async () => {
    const log: string[] = [];
    const end = await converse(deaf, brief, async () => "Stop calling me", desk(log));
    expect(end.reason).toBe("ended");
    expect(log.slice(2)).toEqual(["tool: opt_out", expect.stringMatching(/^said: Understood/)]);
  });

  it("ends a caller that never stops, and hands over to a person", async () => {
    const log: string[] = [];
    const end = await converse(deaf, brief, async () => "Go on.", desk(log));
    expect(end.reason).toBe("time_limit");
    expect(end.seconds).toBeLessThan(CALL_RULES.maxSeconds + 30);
    expect(log.at(-1)).toBe("tool: request_human");
  });

  it("stops talking as soon as the desk says so", async () => {
    let lines = 0;
    const end = await converse(deaf, brief, async () => "Go on.", {
      record: async () => ++lines < 3,
      tool: async () => ({ ok: true }),
    });
    expect(end.reason).toBe("stopped");
    expect(lines).toBe(3);
  });
});

describe("MockVoiceAdapter", () => {
  const ctx = {
    workspaceId: "ws",
    action: "voice.call",
    idempotencyKey: "call:1",
    timeoutMs: 1000,
    correlationId: "c",
  };
  const request = { callId: "1", to: "+12025550101", maxSeconds: 300, scenario: "books" };
  it("places a repeated request once and can look it up in its own workspace only", async () => {
    const mock = new MockVoiceAdapter();
    const first = await mock.startCall(ctx, request);
    expect(await mock.startCall(ctx, request)).toEqual(first);
    expect(mock.placed).toHaveLength(1);
    expect(await mock.getCall(ctx, "1")).toEqual(first);
    expect((await mock.getCall({ ...ctx, workspaceId: "other" }, "1")).kind).toBe("permanent");
  });
  it("reports each provider problem as its own kind", async () => {
    const kind = async (scenario: string) =>
      (await new MockVoiceAdapter().startCall(ctx, { ...request, scenario })).kind;
    expect(await kind("lost")).toBe("unknown");
    expect(await kind("provider_error")).toBe("permanent");
    expect((await new MockVoiceAdapter().startCall(ctx, { ...request, to: "555" })).kind).toBe("permanent");
  });
});

it("has at least 30 distinct practice leads", () => {
  expect(new Set(VOICE_SCENARIOS.map((s) => s.id)).size).toBe(VOICE_SCENARIOS.length);
  expect(VOICE_SCENARIOS.length).toBeGreaterThanOrEqual(30);
});
