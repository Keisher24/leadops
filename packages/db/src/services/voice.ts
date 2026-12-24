import {
  CALL_QUESTIONS,
  CALL_RULES,
  type CallBlock,
  type CallBrief,
  type CallOutcome,
  type CallQuestion,
  type CallToolResult,
  callToolSchemas,
  can,
  canBook,
  isCallTool,
  isClearYes,
  OPEN_CALL_STATUSES,
  type PipelineStage,
} from "@leadops/domain";
import {
  getScenario,
  inCallingHours,
  nextCallingTime,
  VOICE_SCENARIOS,
  wallTimeIn,
} from "@leadops/integrations";
import { aliasedTable, and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database, Executor } from "../client";
import { recordAudit } from "../repositories/audit";
import { enqueueJob } from "../repositories/outbox";
import { consentEvent, contact, lead, user, voiceCall, voiceCallEvent, workspace } from "../schema";
import { allowsTask, bookSlot, lockedLead, openSlots } from "./booking";
import { aiPermission, assess, cancelWaitingCalls, log, permission, type Staff } from "./crm";

export type VoiceCall = typeof voiceCall.$inferSelect;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const leadScope = (ws: string, id: string) => and(eq(lead.workspaceId, ws), eq(lead.id, id));
const callScope = (ws: string, id: string) => and(eq(voiceCall.workspaceId, ws), eq(voiceCall.id, id));
const HOUR = 3_600_000;

/** Every reason this person cannot be called now, apart from the time of day. */
export async function callBlocks(
  db: Executor,
  ws: string,
  leadId: string,
  ignoreCallId?: string,
): Promise<CallBlock[]> {
  const [row] = await db
    .select({ l: lead, c: contact, permission, aiPermission })
    .from(lead)
    .innerJoin(contact, eq(contact.id, lead.contactId))
    .where(leadScope(ws, leadId));
  if (!row) return ["stage"];
  const calls = (
    await db
      .select({ call: voiceCall })
      .from(voiceCall)
      .innerJoin(lead, eq(lead.id, voiceCall.leadId))
      .where(and(eq(voiceCall.workspaceId, ws), eq(lead.contactId, row.c.id)))
  )
    .map((r) => r.call)
    .filter((c) => c.id !== ignoreCallId);
  const { l, c } = row;
  // Permission reads as missing for these two, so name the real reason instead.
  const held = c.suppressed || c.identityConflict;
  const checks: Record<CallBlock, boolean> = {
    suppressed: c.suppressed,
    identity_conflict: c.identityConflict,
    no_ai_permission: !held && !row.aiPermission,
    no_team_permission: !held && !row.permission,
    no_phone: !c.phoneE164,
    no_time_zone: !c.timeZone,
    stage: !allowsTask(l.stage),
    wrong_number: calls.some((x) => x.outcome === "wrong_number" && x.toPhone === c.phoneE164),
    attempts_used: calls.filter((x) => x.startedAt).length >= CALL_RULES.maxAttempts,
    open_call: calls.some((x) => (OPEN_CALL_STATUSES as readonly string[]).includes(x.status)),
  };
  return (Object.keys(checks) as CallBlock[]).filter((k) => checks[k]);
}

export async function requestCall(db: Database, a: Staff, leadId: string, scenario: string) {
  if (!can(a.role, "leads.write") || !UUID.test(leadId)) return false;
  if (!VOICE_SCENARIOS.some((s) => s.id === scenario)) return false;
  return db.transaction(async (tx) => {
    const row = await lockedLead(tx, a.workspaceId, leadId);
    const to = row?.c.phoneE164;
    if (!row || !to || (await callBlocks(tx, a.workspaceId, leadId)).length) return false;
    const [call] = await tx
      .insert(voiceCall)
      .values({ workspaceId: a.workspaceId, leadId, toPhone: to, scenario, requestedBy: a.userId })
      .returning({ id: voiceCall.id });
    if (!call) return false;
    await log(tx, a, leadId, "voice.requested", null, { call: call.id });
    return call.id;
  });
}

/** Locks the lead before the call, the same order everywhere, so changes cannot deadlock. */
async function lockCall(tx: Executor, ws: string, id: string) {
  const [found] = await tx.select({ leadId: voiceCall.leadId }).from(voiceCall).where(callScope(ws, id));
  const row = found && (await lockedLead(tx, ws, found.leadId));
  if (!row) return;
  const [call] = await tx.select().from(voiceCall).where(callScope(ws, id)).for("update");
  return call && { call, row };
}

const setCall = (tx: Executor, call: VoiceCall, patch: Partial<typeof voiceCall.$inferInsert>) =>
  tx.update(voiceCall).set(patch).where(callScope(call.workspaceId, call.id));

async function schedule(tx: Executor, call: VoiceCall, at: Date) {
  await setCall(tx, call, { scheduledFor: at });
  await enqueueJob(tx, {
    type: "voice.call",
    workspaceId: call.workspaceId,
    payload: { callId: call.id },
    dedupeKey: `${call.id}:${at.toISOString()}`,
    correlationId: call.id,
    runAt: at,
    maxAttempts: 3,
  });
}

export type CallDecision = "approve" | "practice" | "decline" | "cancel" | "close";
/**
 * Owner decisions, plus cancelling by whoever can work leads. `practice` approves a run
 * outside calling hours, which the worker accepts only from the simulator.
 */
export async function decideCall(db: Database, a: Staff, id: string, decision: CallDecision) {
  const needs = decision === "cancel" ? "leads.write" : "calls.approve";
  if (!can(a.role, needs) || !UUID.test(id)) return false;
  return db.transaction(async (tx) => {
    const locked = await lockCall(tx, a.workspaceId, id);
    if (!locked) return false;
    const { call, row } = locked;
    const now = new Date();
    if (decision === "approve" || decision === "practice") {
      const zone = row.c.timeZone;
      if (call.status !== "requested" || !zone || row.c.phoneE164 !== call.toPhone) return false;
      if ((await callBlocks(tx, a.workspaceId, call.leadId, call.id)).length) return false;
      const practice = decision === "practice";
      await setCall(tx, call, { status: "approved", practice, decidedBy: a.userId, decidedAt: now });
      await schedule(tx, call, practice ? now : nextCallingTime(now, zone));
    } else if (decision === "decline") {
      if (call.status !== "requested") return false;
      await setCall(tx, call, { status: "declined", decidedBy: a.userId, decidedAt: now, endedAt: now });
    } else if (decision === "cancel") {
      if (call.status !== "requested" && call.status !== "approved") return false;
      await setCall(tx, call, { status: "cancelled", reason: "cancelled_by_staff", endedAt: now });
    } else if (decision === "close") {
      // A person checked what happened. The attempt still counts towards the limit.
      if (call.status !== "needs_review") return false;
      await setCall(tx, call, { status: "completed", outcome: call.outcome ?? "failed", endedAt: now });
    } else return false;
    const type = {
      approve: "voice.approved",
      practice: "voice.approved",
      decline: "voice.declined",
      cancel: "voice.cancelled",
      close: "voice.closed",
    }[decision];
    await log(tx, a, call.leadId, type, null, { call: call.id });
    return true;
  });
}

export type BeginCall =
  | { kind: "skip" }
  /** Already started by an earlier attempt that never reported back. */
  | { kind: "interrupted"; call: VoiceCall }
  | { kind: "start"; call: VoiceCall; brief: CallBrief };

/** The last gate before dialling. Everything is checked again, whatever was true at approval. */
export async function beginCall(
  db: Database,
  ws: string,
  id: string,
  options: { simulated: boolean; now?: Date },
): Promise<BeginCall> {
  const now = options.now ?? new Date();
  return db.transaction(async (tx) => {
    // One gate per workspace, so two workers cannot both see a free line.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`voice:${ws}`}))`);
    const locked = await lockCall(tx, ws, id);
    if (!locked) return { kind: "skip" };
    const { call, row } = locked;
    if (call.status === "in_progress") return { kind: "interrupted", call };
    if (call.status !== "approved") return { kind: "skip" };
    const stop = async (reason: string) => {
      await setCall(tx, call, { status: "cancelled", reason, endedAt: now });
      await log(tx, { workspaceId: ws, worker: true }, call.leadId, "voice.cancelled", null, {
        call: id,
        reason,
      });
      return { kind: "skip" } as const;
    };
    const [block] = await callBlocks(tx, ws, call.leadId, id);
    if (block) return stop(block);
    if (row.c.phoneE164 !== call.toPhone) return stop("number_changed");
    if (call.practice && !options.simulated) return stop("practice_needs_simulator");
    const zone = row.c.timeZone ?? "";
    if (!call.practice && !inCallingHours(now, zone)) {
      await schedule(tx, call, nextCallingTime(now, zone));
      return { kind: "skip" };
    }
    const [busy] = await tx
      .select({
        active: sql<number>`count(*) filter (where ${voiceCall.status} = 'in_progress')::int`,
        today: sql<number>`count(*) filter (where ${voiceCall.startedAt} > ${new Date(+now - 24 * HOUR)})::int`,
      })
      .from(voiceCall)
      .where(eq(voiceCall.workspaceId, ws));
    if ((busy?.today ?? 0) >= CALL_RULES.maxPerDay) {
      await schedule(tx, call, new Date(+now + HOUR));
      return { kind: "skip" };
    }
    if ((busy?.active ?? 0) >= CALL_RULES.maxActive) {
      await schedule(tx, call, new Date(+now + 15_000));
      return { kind: "skip" };
    }
    const [business] = await tx.select({ name: workspace.name }).from(workspace).where(eq(workspace.id, ws));
    await setCall(tx, call, { status: "in_progress", startedAt: now, simulated: options.simulated });
    const unknown = row.l.assessment?.unknown ?? [];
    return {
      kind: "start",
      call: { ...call, status: "in_progress", startedAt: now },
      brief: {
        firstName: row.c.fullName.split(/\s+/)[0] ?? "there",
        company: row.c.company,
        business: business?.name ?? "the team",
        timeZone: zone,
        missing: CALL_QUESTIONS.filter((q) => unknown.includes(q)),
      },
    };
  });
}

/** Nothing was dialled, so the same call may be tried again and does not use up an attempt. */
export async function releaseCall(db: Database, ws: string, id: string) {
  await db
    .update(voiceCall)
    .set({ status: "approved", startedAt: null })
    .where(and(callScope(ws, id), eq(voiceCall.status, "in_progress")));
}

export async function callConnected(
  db: Database,
  ws: string,
  id: string,
  provider: string,
  reference: string,
) {
  await db.update(voiceCall).set({ provider, providerCallId: reference }).where(callScope(ws, id));
}

async function nextSeq(tx: Executor, callId: string) {
  const [last] = await tx
    .select({ seq: sql<number>`coalesce(max(${voiceCallEvent.seq}), 0)::int` })
    .from(voiceCallEvent)
    .where(eq(voiceCallEvent.callId, callId));
  return (last?.seq ?? 0) + 1;
}

/**
 * Adds one line to the transcript. False means the call must end: it is no longer active, or
 * permission was removed while it was running. A goodbye after an opt-out is still recorded.
 */
export async function recordSpeech(
  db: Database,
  ws: string,
  id: string,
  kind: "said" | "heard",
  text: string,
  atSecond: number,
) {
  return db.transaction(async (tx) => {
    const locked = await lockCall(tx, ws, id);
    if (locked?.call.status !== "in_progress") return false;
    const { call } = locked;
    if (call.outcome !== "opted_out" && kind === "said") {
      const blocks = await callBlocks(tx, ws, call.leadId, id);
      if (blocks.some((b) => ["suppressed", "no_ai_permission", "identity_conflict"].includes(b)))
        return false;
    }
    await tx.insert(voiceCallEvent).values({
      workspaceId: ws,
      callId: id,
      seq: await nextSeq(tx, id),
      kind,
      text: text.slice(0, 2000),
      atSecond,
    });
    return true;
  });
}

const REACHED: PipelineStage[] = ["new", "attempting_contact", "no_show"];
type Locked = NonNullable<Awaited<ReturnType<typeof lockCall>>>;

/** "Tuesday, January 5 at 10:00 AM EST": spoken by the caller and checked word for word. */
export function spokenTime(start: Date, zone: string) {
  const day = start.toLocaleDateString("en-US", {
    timeZone: zone,
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const time = start.toLocaleTimeString("en-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return `${day} at ${time}`.replace(/\s/g, " ");
}

/**
 * Runs one tool request. This is the only way a caller can change anything, and it can only
 * touch the lead on this call. Repeating a request id returns the first result.
 */
export async function runCallTool(
  db: Database,
  ws: string,
  id: string,
  request: { id: string; name: string; args: unknown; atSecond: number },
): Promise<CallToolResult> {
  return db.transaction(async (tx) => {
    const locked = await lockCall(tx, ws, id);
    if (!locked) return { ok: false, error: "call_not_found" };
    const events = await tx
      .select()
      .from(voiceCallEvent)
      .where(eq(voiceCallEvent.callId, id))
      .orderBy(asc(voiceCallEvent.seq));
    const repeat = events.find((e) => e.toolId === request.id);
    if (repeat) return repeat.result ?? { ok: false, error: "no_result" };
    if (locked.call.status !== "in_progress") return { ok: false, error: "call_not_active" };
    const parsed = isCallTool(request.name) ? callToolSchemas[request.name].safeParse(request.args) : null;
    const result: CallToolResult = !parsed
      ? { ok: false, error: "unknown_tool" }
      : !parsed.success
        ? { ok: false, error: "invalid_request" }
        : await act(tx, locked, request.name, parsed.data, events);
    await tx.insert(voiceCallEvent).values({
      workspaceId: ws,
      callId: id,
      seq: (events.at(-1)?.seq ?? 0) + 1,
      kind: "tool",
      atSecond: request.atSecond,
      toolId: request.id,
      tool: request.name.slice(0, 64),
      args: parsed?.success ? (parsed.data as Record<string, unknown>) : null,
      result,
    });
    return result;
  });
}

type Event = typeof voiceCallEvent.$inferSelect;
async function act(
  tx: Executor,
  { call, row }: Locked,
  name: string,
  data: unknown,
  events: Event[],
): Promise<CallToolResult> {
  const { workspaceId: ws, leadId } = call;
  const worker = { workspaceId: ws, worker: true } as const;
  const zone = row.c.timeZone ?? "";
  const bump = { version: row.l.version + 1 };

  if (name === "opt_out") {
    const { scope } = data as { scope: "all" | "ai" };
    if (scope === "all") await tx.update(contact).set({ suppressed: true }).where(eq(contact.id, row.c.id));
    await tx.insert(consentEvent).values(
      (scope === "all" ? (["ai_calls", "human_follow_up"] as const) : (["ai_calls"] as const)).map(
        (purpose) => ({
          workspaceId: ws,
          contactId: row.c.id,
          purpose,
          action: "revoke" as const,
          copyVersion: "ai-call-v1",
          origin: "ai_call",
          occurredAt: new Date(),
        }),
      ),
    );
    await cancelWaitingCalls(tx, ws, row.c.id, "suppressed");
    await setCall(tx, call, { outcome: "opted_out", reason: scope === "ai" ? "ai_calls_only" : null });
    await tx
      .update(lead)
      // Refusing the AI is not refusing the team, so a person picks it up.
      .set({ ...bump, nextActionAt: scope === "ai" ? new Date() : null })
      .where(row.scope);
    await log(tx, worker, leadId, scope === "all" ? "suppress" : "revoke_ai", "Said so on the AI call.", {
      call: call.id,
    });
    return { ok: true, ended: true };
  }
  // After an opt-out nothing else may happen on this call.
  if (call.outcome === "opted_out") return { ok: false, error: "opted_out" };
  const blocks = await callBlocks(tx, ws, leadId, call.id);
  if (blocks.some((b) => b.startsWith("no_") || b === "suppressed" || b === "identity_conflict"))
    return { ok: false, error: "permission_removed" };

  if (name === "record_answer") {
    const answer = data as { question: CallQuestion; value: string; quote: string };
    // The answer must rest on something the lead really said on this call.
    if (!events.some((e) => e.kind === "heard" && e.text?.includes(answer.quote)))
      return { ok: false, error: "quote_not_heard" };
    if (!row.l.assessment?.unknown.includes(answer.question) && row.l.verified[answer.question] !== undefined)
      return { ok: false, error: "already_verified" };
    await tx
      .update(lead)
      .set({ ...bump, verified: { ...row.l.verified, [answer.question]: answer.value } })
      .where(row.scope);
    await assess(tx, ws, leadId, row.l.assessment?.submissionId);
    await log(tx, worker, leadId, "voice.answer", `“${answer.quote}”`, {
      call: call.id,
      field: answer.question,
      from: row.l.verified[answer.question] ?? null,
      to: answer.value,
    });
    return { ok: true };
  }
  if (name === "list_times") {
    const { part } = data as { part: "any" | "morning" | "afternoon" };
    const segment = row.l.overrideSegment ?? row.l.assessment?.segment;
    if (segment === "unsuitable" || segment === "budget_limited") return { ok: false, error: "not_offered" };
    const offered = new Set(events.flatMap((e) => offeredTimes(e).map((t) => t.slotId)));
    const soonest = Date.now() + 2 * HOUR;
    const fits = (await openSlots(tx, ws, zone)).filter((s) => {
      const { hour } = wallTimeIn(new Date(s.startUtc), zone);
      return (
        +new Date(s.startUtc) >= soonest &&
        !offered.has(s.slotId) &&
        hour >= CALL_RULES.startHour &&
        hour < CALL_RULES.endHour &&
        (part === "any" || (part === "morning") === hour < 12)
      );
    });
    const label = (s: { startUtc: string }) => spokenTime(new Date(s.startUtc), zone);
    const day = (s: { startUtc: string }) => label(s).split(" at ")[0];
    const first = fits[0];
    // Two different days when possible, so there is a real choice.
    const second = first && (fits.find((s) => day(s) !== day(first)) ?? fits[1]);
    return {
      ok: true,
      times: [first, second].flatMap((s) => (s ? [{ slotId: s.slotId, label: label(s) }] : [])),
    };
  }
  if (name === "book_time") {
    const { slotId } = data as { slotId: string };
    const time = events.flatMap(offeredTimes).find((t) => t.slotId === slotId);
    if (!time) return { ok: false, error: "not_an_offered_time" };
    // The caller must have read back this exact time, and the reply must be a plain yes.
    const speech = events.filter((e) => e.kind !== "tool");
    const [question, reply] = speech.slice(-2);
    if (question?.kind !== "said" || !question.text?.includes(time.label))
      return { ok: false, error: "read_back_first" };
    if (reply?.kind !== "heard" || !isClearYes(reply.text ?? "")) return { ok: false, error: "no_clear_yes" };
    if (!canBook(row.l.stage) && !REACHED.includes(row.l.stage))
      return { ok: false, error: "already_booked" };
    const saved = await bookSlot(tx, worker, row, slotId, zone, `Agreed on the AI call: “${reply.text}”`);
    if (!saved) return { ok: false, error: "slot_taken" };
    await setCall(tx, call, { outcome: "booked" });
    return { ok: true, label: time.label };
  }
  const outcome =
    name === "request_human" ? ("needs_human" as const) : (data as { outcome: CallOutcome }).outcome;
  // A meeting already booked on this call stays the result.
  if (!call.outcome)
    await setCall(tx, call, {
      outcome,
      reason: name === "request_human" ? (data as { reason: string }).reason : null,
    });
  return { ok: true, ended: true };
}

const offeredTimes = (e: Event) => (e.tool === "list_times" && e.result?.ok ? (e.result.times ?? []) : []);

/** Contact event type for each result, so dashboards count AI calls like any other call. */
const CONTACT_EVENT: Partial<Record<CallOutcome, string>> = {
  no_answer: "no_answer",
  busy: "no_answer",
  voicemail: "voicemail",
  failed: "failed",
};
const FOLLOW_UP: CallOutcome[] = ["needs_human", "dropped", "callback"];

/** Closes the call once, moves the lead and puts it back in front of a person when needed. */
export async function finishCall(
  db: Database,
  ws: string,
  id: string,
  end: { fallback: CallOutcome; seconds: number; reason?: string },
) {
  return db.transaction(async (tx) => {
    const locked = await lockCall(tx, ws, id);
    if (locked?.call.status !== "in_progress") return false;
    const { call, row } = locked;
    const outcome = call.outcome ?? end.fallback;
    const now = new Date();
    await setCall(tx, call, {
      status: "completed",
      outcome,
      endedAt: now,
      durationSeconds: end.seconds,
      reason: call.reason ?? end.reason ?? null,
    });
    const { l } = row;
    let stage = l.stage;
    let due = l.nextActionAt;
    if (
      outcome !== "booked" &&
      outcome !== "wrong_number" &&
      !(outcome === "opted_out" && row.c.suppressed)
    ) {
      const unanswered = Object.hasOwn(CONTACT_EVENT, outcome);
      if (REACHED.includes(stage)) stage = unanswered ? "attempting_contact" : "contacted";
      if (FOLLOW_UP.includes(outcome)) {
        due =
          outcome === "callback" ? nextCallingTime(new Date(+now + 20 * HOUR), row.c.timeZone ?? "UTC") : now;
        if (stage === "contacted") stage = "nurture";
      }
    }
    if (stage !== l.stage || +(due ?? 0) !== +(l.nextActionAt ?? 0))
      await tx
        .update(lead)
        .set({ stage, nextActionAt: due, version: l.version + 1 })
        .where(row.scope);
    await log(
      tx,
      { workspaceId: ws, worker: true },
      call.leadId,
      CONTACT_EVENT[outcome] ?? "answered",
      null,
      {
        call: id,
        outcome,
        from: l.stage,
        to: stage,
        ...(due && +due !== +(l.nextActionAt ?? 0) && { due: due.toISOString() }),
      },
    );
    return true;
  });
}

/** The provider's answer was lost. Park the call for a person; never dial again on a guess. */
export async function parkCall(db: Database, ws: string, id: string, reason: string) {
  const [row] = await db
    .update(voiceCall)
    .set({ status: "needs_review", reason })
    .where(and(callScope(ws, id), eq(voiceCall.status, "in_progress")))
    .returning({ leadId: voiceCall.leadId });
  if (row)
    await recordAudit(db, {
      workspaceId: ws,
      actorType: "worker",
      action: "voice.needs_review",
      targetType: "voice_call",
      targetId: id,
      details: { reason },
    });
}

const requester = aliasedTable(user, "requester");
const decider = aliasedTable(user, "decider");
const callRows = (db: Database) =>
  db
    .select({
      call: voiceCall,
      name: contact.fullName,
      company: contact.company,
      zone: contact.timeZone,
      requestedBy: requester.name,
      decidedBy: decider.name,
      workspaceZone: workspace.timeZone,
    })
    .from(voiceCall)
    .innerJoin(lead, eq(lead.id, voiceCall.leadId))
    .innerJoin(contact, eq(contact.id, lead.contactId))
    .innerJoin(workspace, eq(workspace.id, voiceCall.workspaceId))
    .leftJoin(requester, eq(requester.id, voiceCall.requestedBy))
    .leftJoin(decider, eq(decider.id, voiceCall.decidedBy))
    .$dynamic();

/** Open calls first come, first served, then the latest 50 finished ones. */
export async function listCalls(db: Database, a: Staff) {
  if (!can(a.role, "leads.read")) throw Error("Forbidden");
  const open = inArray(voiceCall.status, [...OPEN_CALL_STATUSES]);
  const mine = eq(voiceCall.workspaceId, a.workspaceId);
  const [waiting, past] = await Promise.all([
    callRows(db).where(and(mine, open)).orderBy(asc(voiceCall.createdAt)).limit(100),
    callRows(db)
      .where(and(mine, sql`not ${open}`))
      .orderBy(desc(voiceCall.createdAt))
      .limit(50),
  ]);
  return { waiting, past };
}

export async function callDetail(db: Database, a: Staff, id: string) {
  if (!can(a.role, "leads.read") || !UUID.test(id)) return;
  const [row] = await callRows(db).where(callScope(a.workspaceId, id));
  if (!row) return;
  const events = await db
    .select()
    .from(voiceCallEvent)
    .where(and(eq(voiceCallEvent.workspaceId, a.workspaceId), eq(voiceCallEvent.callId, id)))
    .orderBy(asc(voiceCallEvent.seq));
  const zone = row.zone;
  return {
    ...row,
    events,
    scenario: getScenario(row.call.scenario ?? undefined).label ?? null,
    blocks: row.call.status === "requested" ? await callBlocks(db, a.workspaceId, row.call.leadId, id) : [],
    /** When it would run if approved now. */
    opens: zone ? nextCallingTime(new Date(), zone) : null,
  };
}

/** What the lead page needs: whether a call can be requested, and earlier calls. */
export async function leadCalls(db: Database, a: Staff, leadId: string) {
  if (!can(a.role, "leads.read") || !UUID.test(leadId)) return { blocks: [], calls: [] };
  const [blocks, calls] = await Promise.all([
    callBlocks(db, a.workspaceId, leadId),
    db
      .select()
      .from(voiceCall)
      .where(and(eq(voiceCall.workspaceId, a.workspaceId), eq(voiceCall.leadId, leadId)))
      .orderBy(desc(voiceCall.createdAt))
      .limit(5),
  ]);
  return { blocks, calls };
}
