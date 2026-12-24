import { randomUUID } from "node:crypto";
import {
  beginCall,
  callDetail,
  change,
  type Database,
  DEMO_CAMPAIGN_SLUG,
  decideCall,
  detail,
  ingestSubmission,
  openSlots,
  requestCall,
  runCallTool,
  type Staff,
  schema,
  seedDemoData,
} from "@leadops/db";
import { createTestDb, truncateAll } from "@leadops/db/testing";
import {
  getScenario,
  MockVoiceAdapter,
  practiceLead,
  ScriptedCaller,
  VOICE_SCENARIOS,
} from "@leadops/integrations";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { JobContext } from "./handlers";
import { placeCall, type VoiceDeps } from "./voice-call";

const { db, close } = createTestDb();
const { voiceCall, voiceCallEvent, booking, contact, consentEvent, lead, membership, outboxJob } = schema;
let owner: Staff, setter: Staff, reviewer: Staff, outsider: Staff;
const zone = "America/Toronto";
let phone = 1000;

beforeAll(async () => {
  await truncateAll(db);
  const { workspaces } = await seedDemoData(db, {
    password: "integration-test-password",
    leadCount: 1,
    isolationLeadCount: 1,
  });
  const team = await db.select().from(membership);
  const find = (role: string, slug: string) =>
    team.find((m) => m.role === role && m.workspaceId === workspaces[slug]) as Staff;
  owner = find("owner", "demo-agency");
  setter = find("setter", "demo-agency");
  reviewer = find("reviewer", "demo-agency");
  outsider = find("owner", "demo-isolation");
});
beforeEach(async () => {
  // Limits are per workspace, so each test starts with an empty call list and calendar.
  await db.delete(voiceCall);
  await db.delete(booking);
});
afterAll(close);

/** A lead with every call question still open. */
async function newLead(over: Record<string, unknown> = {}) {
  const result = await ingestSubmission(db, {
    slug: DEMO_CAMPAIGN_SLUG,
    request: {
      idempotencyKey: `voice-${randomUUID()}`,
      formVersion: 1,
      answers: {
        full_name: "Avery Example",
        email: `${randomUUID()}@voice.example.test`,
        phone: `+1202555${phone++}`,
        company: "Example (synthetic)",
        operating_status: "other",
        business_budget: "unsure",
        buy_timeline: "unsure",
        decision_authority: "unsure",
        primary_goal: ["other"],
        primary_goal_other: "Something else",
        timezone: zone,
        contact_permissions: ["human_follow_up", "ai_calls"],
        ...over,
      },
      attribution: { firstTouch: null, lastTouch: null },
    },
    correlationId: "voice-test",
    resendWindowHours: 24,
  });
  if (result.kind !== "created") throw Error(result.kind);
  const [sub] = await db
    .select({ id: schema.submission.leadId })
    .from(schema.submission)
    .where(eq(schema.submission.id, result.submissionId));
  return sub?.id ?? "";
}
async function approved(leadId: string, scenario = "books") {
  const id = await requestCall(db, setter, leadId, scenario);
  if (!id) throw Error("request refused");
  expect(await decideCall(db, owner, id, "practice")).toBe(true);
  return id;
}
function run(id: string, deps: Partial<VoiceDeps> = {}, attempt = 1) {
  const ctx: JobContext = {
    jobId: id,
    workspaceId: owner.workspaceId,
    correlationId: id,
    attempt,
    maxAttempts: 3,
    db: db as Database,
  };
  return placeCall({ callId: id }, ctx, {
    voice: new MockVoiceAdapter(),
    caller: new ScriptedCaller(),
    ...deps,
  });
}
const getCall = async (id: string) => {
  const [row] = await db.select().from(voiceCall).where(eq(voiceCall.id, id));
  if (!row) throw Error("no call");
  return row;
};
const eventsOf = (id: string) =>
  db.select().from(voiceCallEvent).where(eq(voiceCallEvent.callId, id)).orderBy(voiceCallEvent.seq);
const leadRow = async (id: string) => {
  const row = await detail(db, owner, id);
  if (!row) throw Error("no lead");
  return row;
};
const bookingsOf = (id: string) => db.select().from(booking).where(eq(booking.leadId, id));

describe("practice leads", () => {
  it.each(VOICE_SCENARIOS)("$id ends as expected with only the facts they gave", async (scenario) => {
    const leadId = await newLead();
    const id = await approved(leadId, scenario.id);
    await run(id);
    const call = await getCall(id);
    const row = await leadRow(leadId);
    const events = await eventsOf(id);
    const said = events.filter((e) => e.kind === "said").map((e) => e.text ?? "");

    expect(call.outcome).toBe(scenario.expect.outcome);
    expect(call.status).toBe(scenario.expect.outcome ? "completed" : "needs_review");
    expect(call.simulated).toBe(true);
    expect(row.l.verified).toEqual(scenario.expect.facts ?? {});
    // Booked, said to be booked, and on the calendar must always agree.
    const booked = scenario.expect.outcome === "booked";
    expect(await bookingsOf(leadId)).toHaveLength(booked ? 1 : 0);
    expect(row.l.stage === "booked").toBe(booked);
    expect(said.some((t) => /you’re booked/i.test(t))).toBe(booked);
    if (said.length) expect(said[0]).toMatch(/AI assistant/);
    if (scenario.expect.outcome === "opted_out") {
      const at = events.findIndex((e) => e.tool === "opt_out");
      expect(events.slice(at + 1).every((e) => e.kind === "said")).toBe(true);
      expect(events.slice(at + 1).length).toBeLessThanOrEqual(1);
      expect(row.aiPermission).toBe(false);
      expect(await requestCall(db, setter, leadId, "books")).toBe(false);
    }
    if (["needs_human", "dropped", "callback"].includes(scenario.expect.outcome ?? ""))
      expect(row.l.nextActionAt).not.toBeNull();
  });
});

describe("before a call", () => {
  it("needs a role, both permissions, a number, a time zone and an open stage", async () => {
    const ok = await newLead();
    for (const who of [reviewer, outsider]) expect(await requestCall(db, who, ok, "books")).toBe(false);
    expect(await requestCall(db, setter, ok, "not-a-scenario")).toBe(false);
    for (const contact_permissions of [[], ["human_follow_up"], ["ai_calls"]])
      expect(await requestCall(db, setter, await newLead({ contact_permissions }), "books")).toBe(false);
    expect(await requestCall(db, setter, await newLead({ phone: undefined }), "books")).toBe(false);
    const closed = await newLead();
    await change(db, setter, closed, 1, "stage", "lost", "Closed");
    expect(await requestCall(db, setter, closed, "books")).toBe(false);

    const both = await Promise.all([1, 2].map(() => requestCall(db, setter, ok, "books")));
    expect(both.filter(Boolean)).toHaveLength(1);
  });

  it("is approved by an owner only, once", async () => {
    const id = (await requestCall(db, setter, await newLead(), "books")) || "";
    for (const who of [setter, reviewer, outsider])
      for (const what of ["approve", "practice", "decline"] as const)
        expect(await decideCall(db, who, id, what)).toBe(false);
    expect(await run(id)).toEqual({ kind: "success" });
    expect((await getCall(id)).status).toBe("requested");
    const twice = await Promise.all([1, 2].map(() => decideCall(db, owner, id, "practice")));
    expect(twice.filter(Boolean)).toHaveLength(1);
    expect(await callDetail(db, outsider, id)).toBeUndefined();
    expect(await callDetail(db, reviewer, id)).toBeDefined();
  });

  it("lets staff record AI permission separately from team permission", async () => {
    const id = await newLead({ contact_permissions: ["human_follow_up"] });
    expect(await change(db, reviewer, id, 1, "permit_ai", "phone_call", "Said yes")).toBe(false);
    expect(await change(db, setter, id, 1, "permit_ai", "phone_call", "Said yes")).toBe(true);
    expect((await leadRow(id)).aiPermission).toBe(true);
    const call = (await requestCall(db, setter, id, "books")) || "";
    expect(await change(db, setter, id, 2, "revoke_ai", "", "Changed their mind")).toBe(true);
    const row = await leadRow(id);
    expect([row.aiPermission, row.permission]).toEqual([false, true]);
    expect((await getCall(call)).status).toBe("cancelled");
  });

  it("never dials when the person opts out after approval", async () => {
    const leadId = await newLead();
    const id = await approved(leadId);
    const voice = new MockVoiceAdapter();
    expect(await change(db, setter, leadId, 1, "suppress", "", "Opted out")).toBe(true);
    await run(id, { voice });
    expect((await getCall(id)).status).toBe("cancelled");
    // The same holds if the opt-out bypasses that code path.
    const second = await newLead();
    const other = await approved(second);
    const { c } = await leadRow(second);
    await db.update(contact).set({ suppressed: true }).where(eq(contact.id, c.id));
    await run(other, { voice });
    expect(await getCall(other)).toMatchObject({ status: "cancelled", reason: "suppressed" });
    const third = await newLead();
    const moved = await approved(third);
    await db
      .update(contact)
      .set({ phoneE164: "+12025559999" })
      .where(eq(contact.id, (await leadRow(third)).c.id));
    await run(moved, { voice });
    expect(await getCall(moved)).toMatchObject({ status: "cancelled", reason: "number_changed" });
    expect(voice.placed).toEqual([]);
  });

  it("waits for calling hours, and practice runs need the simulator", async () => {
    const id = (await requestCall(db, setter, await newLead(), "books")) || "";
    expect(await decideCall(db, owner, id, "approve")).toBe(true);
    const voice = new MockVoiceAdapter();
    const saturday = new Date("2099-01-03T17:00:00Z");
    await run(id, { voice, now: () => saturday });
    const waiting = await getCall(id);
    expect(waiting.status).toBe("approved");
    expect(waiting.scheduledFor?.toISOString()).toBe("2099-01-05T14:00:00.000Z");
    const jobs = await db.select().from(outboxJob).where(eq(outboxJob.correlationId, id));
    expect(jobs.some((j) => j.runAt.toISOString() === "2099-01-05T14:00:00.000Z")).toBe(true);
    expect(voice.placed).toEqual([]);
    const practice = await approved(await newLead());
    expect(await beginCall(db, owner.workspaceId, practice, { simulated: false })).toEqual({ kind: "skip" });
    expect((await getCall(practice)).reason).toBe("practice_needs_simulator");
  });

  it("runs one call at a time and stops at the daily limit", async () => {
    const ids = await Promise.all([await newLead(), await newLead()].map((l) => approved(l)));
    const begun = await Promise.all(
      ids.map((id) => beginCall(db, owner.workspaceId, id, { simulated: true })),
    );
    expect(begun.map((b) => b.kind).sort()).toEqual(["skip", "start"]);
    await db.update(voiceCall).set({ status: "completed", outcome: "completed" });
    const old = await getCall(ids[0] as string);
    const { id: _, ...copy } = old;
    await db.insert(voiceCall).values(Array.from({ length: 20 }, () => ({ ...copy, startedAt: new Date() })));
    const late = await approved(await newLead());
    expect((await beginCall(db, owner.workspaceId, late, { simulated: true })).kind).toBe("skip");
    expect((await getCall(late)).status).toBe("approved");
  });
});

describe("when things go wrong", () => {
  it("does not dial twice for duplicate or interrupted jobs", async () => {
    const leadId = await newLead();
    const id = await approved(leadId);
    const voice = new MockVoiceAdapter();
    await Promise.all([run(id, { voice }), run(id, { voice })]);
    await run(id, { voice });
    expect(voice.placed).toHaveLength(1);

    const second = await approved(await newLead());
    expect((await beginCall(db, owner.workspaceId, second, { simulated: true })).kind).toBe("start");
    expect(await run(second, { voice })).toEqual({ kind: "unknown", error: "call_interrupted" });
    expect(voice.placed).toHaveLength(1);
    expect(await getCall(second)).toMatchObject({ status: "needs_review", reason: "interrupted" });
    expect(await decideCall(db, setter, second, "close")).toBe(false);
    expect(await decideCall(db, owner, second, "close")).toBe(true);
    expect((await getCall(second)).outcome).toBe("failed");
  });

  it("retries a busy provider without using up an attempt, then gives up", async () => {
    const id = await approved(await newLead());
    class Busy extends MockVoiceAdapter {
      override startCall: MockVoiceAdapter["startCall"] = async () => ({
        kind: "retryable",
        code: "provider_busy",
        message: "",
      });
    }
    expect((await run(id, { voice: new Busy() })).kind).toBe("retryable");
    expect(await getCall(id)).toMatchObject({ status: "approved", startedAt: null });
    expect((await run(id, { voice: new Busy() }, 3)).kind).toBe("permanent");
    expect(await getCall(id)).toMatchObject({ status: "completed", outcome: "failed" });
  });

  it("allows two attempts per person, and none after a wrong number", async () => {
    const leadId = await newLead();
    for (let i = 0; i < 2; i++) await run(await approved(leadId, "no_answer"));
    expect((await leadRow(leadId)).l.stage).toBe("attempting_contact");
    expect(await requestCall(db, setter, leadId, "books")).toBe(false);
    const wrong = await newLead();
    await run(await approved(wrong, "wrong_number"));
    expect(await requestCall(db, setter, wrong, "books")).toBe(false);
  });

  it("offers fresh times when someone else takes the slot during the call", async () => {
    const leadId = await newLead();
    const rival = await newLead();
    const id = await approved(leadId);
    let taken = false;
    const lead1 = practiceLead(getScenario("books"));
    await run(id, {
      callee: () => async (said) => {
        if (said.intent === "confirm" && !taken) {
          taken = true;
          const offered = (await eventsOf(id)).find((e) => e.tool === "list_times")?.result;
          const slot = offered?.ok ? offered.times?.[0]?.slotId : undefined;
          await db.insert(booking).values({
            workspaceId: owner.workspaceId,
            leadId: rival,
            leadVersion: 99,
            providerId: "rival",
            startsAt: new Date((slot ?? "").replace("mock_slot_", "")),
            timeZone: zone,
          });
        }
        return lead1(said);
      },
    });
    expect((await getCall(id)).outcome).toBe("booked");
    expect(await bookingsOf(leadId)).toHaveLength(1);
    const tools = (await eventsOf(id)).filter((e) => e.tool === "book_time").map((e) => e.result);
    expect(tools[0]).toEqual({ ok: false, error: "slot_taken" });
  });

  it("ends the call when permission is removed while talking", async () => {
    const leadId = await newLead();
    const id = await approved(leadId);
    const person = practiceLead(getScenario("books"));
    await run(id, {
      callee: () => async (said) => {
        if (said.intent === "business_budget") {
          const { l } = await leadRow(leadId);
          expect(await change(db, setter, leadId, l.version, "revoke_ai", "", "Emailed us")).toBe(true);
        }
        return person(said);
      },
    });
    expect(await getCall(id)).toMatchObject({ outcome: "opted_out", reason: "permission_removed" });
    expect((await leadRow(leadId)).l.verified).not.toHaveProperty("business_budget");
    expect(await bookingsOf(leadId)).toHaveLength(0);
  });
});

describe("tools refuse anything the rules do not allow", () => {
  let id: string, leadId: string, n: number;
  const tool = (name: string, args: unknown, key = `x${++n}`) =>
    runCallTool(db, owner.workspaceId, id, { id: key, name, args, atSecond: 0 });
  const speak = async (kind: "said" | "heard", text: string) => {
    const seq = (await eventsOf(id)).length + 1;
    await db.insert(voiceCallEvent).values({ workspaceId: owner.workspaceId, callId: id, seq, kind, text });
  };
  beforeEach(async () => {
    n = 0;
    leadId = await newLead({ operating_status: "active", business_budget: "5000_plus" });
    id = await approved(leadId);
    expect((await beginCall(db, owner.workspaceId, id, { simulated: true })).kind).toBe("start");
  });

  it("records only what was heard, once", async () => {
    const args = { question: "buy_timeline", value: "now_14d", quote: "next week" };
    expect(await tool("record_answer", args)).toEqual({ ok: false, error: "quote_not_heard" });
    await speak("said", "How about next week?");
    expect(await tool("record_answer", args)).toEqual({ ok: false, error: "quote_not_heard" });
    await speak("heard", "Yes, next week.");
    expect(await tool("record_answer", args, "same")).toEqual({ ok: true });
    expect(await tool("record_answer", args, "same")).toEqual({ ok: true });
    const { l, history } = await leadRow(leadId);
    expect(l.verified).toEqual({ buy_timeline: "now_14d" });
    expect(history.filter((h) => h.event.type === "voice.answer")).toHaveLength(1);
  });

  it("does not replace a fact staff verified", async () => {
    const { l } = await leadRow(leadId);
    await change(db, setter, leadId, l.version, "verify", "buy_timeline:later", "Told me");
    await speak("heard", "next week");
    expect(
      await tool("record_answer", { question: "buy_timeline", value: "now_14d", quote: "next week" }),
    ).toEqual({ ok: false, error: "already_verified" });
  });

  it("books only an offered time, read back, with a clear yes", async () => {
    const [free] = await openSlots(db, owner.workspaceId, zone);
    expect(await tool("book_time", { slotId: free?.slotId })).toMatchObject({ error: "not_an_offered_time" });
    const listed = await tool("list_times", {});
    const time = listed.ok ? listed.times?.[0] : undefined;
    if (!time) throw Error("no times");
    const book = () => tool("book_time", { slotId: time.slotId });
    expect(await book()).toMatchObject({ error: "read_back_first" });
    await speak("said", "Shall I book it?");
    await speak("heard", "Yes");
    expect(await book()).toMatchObject({ error: "read_back_first" });
    await speak("said", `Shall I book ${time.label}?`);
    expect(await book()).toMatchObject({ error: "read_back_first" });
    await speak("heard", "Yes, but maybe Friday?");
    expect(await book()).toMatchObject({ error: "no_clear_yes" });
    expect(await bookingsOf(leadId)).toHaveLength(0);
    await speak("said", `Shall I book ${time.label}?`);
    await speak("heard", "Yes.");
    expect(await book()).toEqual({ ok: true, label: time.label });
    expect(await book()).toMatchObject({ ok: false });
    expect(await bookingsOf(leadId)).toHaveLength(1);
  });

  it("rejects unknown tools, extra fields and other workspaces", async () => {
    expect(await tool("delete_lead", {})).toEqual({ ok: false, error: "unknown_tool" });
    expect(await tool("constructor", {})).toEqual({ ok: false, error: "unknown_tool" });
    expect(await tool("list_times", { leadId: "other" })).toEqual({ ok: false, error: "invalid_request" });
    expect(
      await runCallTool(db, outsider.workspaceId, id, { id: "z", name: "list_times", args: {}, atSecond: 0 }),
    ).toEqual({ ok: false, error: "call_not_found" });
  });

  it("does nothing more after an opt-out, which reaches the whole person", async () => {
    expect(await tool("opt_out", { scope: "all" })).toEqual({ ok: true, ended: true });
    for (const [name, args] of [
      ["list_times", {}],
      ["end_call", { outcome: "completed" }],
    ] as const)
      expect(await tool(name, args)).toEqual({ ok: false, error: "opted_out" });
    const { c, permission } = await leadRow(leadId);
    expect([c.suppressed, permission]).toEqual([true, false]);
    const revoked = await db
      .select()
      .from(consentEvent)
      .where(and(eq(consentEvent.contactId, c.id), eq(consentEvent.action, "revoke")));
    expect(revoked).toHaveLength(2);
    const [l] = await db.select().from(lead).where(eq(lead.id, leadId));
    expect(l?.nextActionAt).toBeNull();
  });
});
