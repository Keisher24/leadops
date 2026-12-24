import { can, canBook, type PipelineStage } from "@leadops/domain";
import {
  isValidTimeZone,
  MockCalendarAdapter,
  timeZoneOffsetMinutes,
  zonedWallTimeToUtc,
} from "@leadops/integrations";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import type { Database, Executor } from "../client";
import { recordAudit } from "../repositories/audit";
import { enqueueJob } from "../repositories/outbox";
import { activity, booking, contact, lead } from "../schema";
import { type Actor, log, permission, type Staff } from "./crm";

const week = 7 * 86400000;
const context = (workspaceId: string, key: string) => ({
  workspaceId,
  action: "calendar.simulate",
  idempotencyKey: key,
  correlationId: key,
  timeoutMs: 3000,
});

export async function available(db: Database, a: Staff, zone: string) {
  return can(a.role, "leads.write") ? openSlots(db, a.workspaceId, zone) : [];
}

/** Open times in the next seven days. Callers check access first. */
export async function openSlots(db: Executor, workspaceId: string, zone: string) {
  const from = new Date(),
    to = new Date(+from + week);
  const result = await new MockCalendarAdapter().listSlots(context(workspaceId, "availability"), {
    fromUtc: from.toISOString(),
    toUtc: to.toISOString(),
    timeZone: zone,
    durationMinutes: 30,
  });
  if (result.kind !== "success") return [];
  const taken = await db
    .select({ start: booking.startsAt })
    .from(booking)
    .where(and(eq(booking.workspaceId, workspaceId), gte(booking.startsAt, from), lt(booking.startsAt, to)));
  const busy = new Set(taken.map((t) => t.start.toISOString()));
  return result.value.filter((s) => !busy.has(s.startUtc));
}

// Reject skipped and repeated local minutes instead of silently guessing a DST offset.
export function localMinute(value: string, zone: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) || !isValidTimeZone(zone)) return null;
  const wall = {
    year: +value.slice(0, 4),
    month: +value.slice(5, 7),
    day: +value.slice(8, 10),
    hour: +value.slice(11, 13),
    minute: +value.slice(14),
  };
  const instant = zonedWallTimeToUtc(wall, zone);
  if (!instant) return null;
  const offset = timeZoneOffsetMinutes(instant, zone);
  for (const shift of [-86400000, 86400000]) {
    const other = timeZoneOffsetMinutes(new Date(+instant + shift), zone);
    const candidate = new Date(+instant + (offset - other) * 60000);
    if (other !== offset && timeZoneOffsetMinutes(candidate, zone) === other) return null;
  }
  return instant;
}

export function allowsTask(stage: PipelineStage) {
  return !["lost", "disqualified", "won", "booked"].includes(stage);
}

export async function lockedLead(tx: Executor, ws: string, id: string) {
  const scope = and(eq(lead.workspaceId, ws), eq(lead.id, id));
  const [row] = await tx
    .select({ l: lead, c: contact })
    .from(lead)
    .innerJoin(contact, eq(contact.id, lead.contactId))
    .where(scope)
    .for("update");
  if (!row) return;
  // Read latest consent after any competing writer releases its lock.
  const [allowed] = await tx
    .select({ permission })
    .from(lead)
    .innerJoin(contact, eq(contact.id, lead.contactId))
    .where(scope);
  return { ...row, allowed: allowed?.permission, scope };
}

export const outcomes = ["answered", "no_answer", "voicemail", "failed", "needs_human"] as const;
export async function followUp(
  db: Database,
  a: Staff,
  id: string,
  version: number,
  action: string,
  when: string,
  zone: string,
  note: string,
) {
  if (!can(a.role, "leads.write") || !note.trim() || note.length > 1000 || note.includes("\0")) return false;
  return db.transaction(async (tx) => {
    const row = await lockedLead(tx, a.workspaceId, id);
    if (
      !row ||
      row.l.version !== version ||
      !row.allowed ||
      (!allowsTask(row.l.stage) && row.l.stage !== "booked") ||
      row.c.timeZone !== zone
    )
      return false;
    const { l } = row;
    if (l.stage === "booked") {
      const [meeting] = await tx
        .select()
        .from(booking)
        .where(and(eq(booking.workspaceId, a.workspaceId), eq(booking.leadId, id)))
        .orderBy(desc(booking.leadVersion))
        .limit(1);
      if (!meeting || +meeting.startsAt > Date.now() || action !== "schedule") return false;
    }
    const due = when ? localMinute(when, zone) : null;
    if (when && (!due || +due <= Date.now())) return false;
    if (action === "schedule") {
      if (!due) return false;
    } else if (action === "complete") {
      if (!l.nextActionAt || due) return false;
    } else if (!outcomes.some((o) => o === action)) return false;
    let stage = l.stage;
    if (stage === "new" || stage === "attempting_contact" || stage === "no_show") {
      if (action === "answered") stage = "contacted";
      else if (["no_answer", "voicemail", "failed"].includes(action)) stage = "attempting_contact";
    }
    if (due && (canBook(stage) || stage === "new" || stage === "booked")) stage = "nurture";
    if (!due && stage === "nurture") stage = "contacted";
    await tx
      .update(lead)
      .set({ stage, version: version + 1, nextActionAt: due, assignedUserId: l.assignedUserId ?? a.userId })
      .where(row.scope);
    await log(tx, a, id, action, note, {
      from: l.stage,
      to: stage,
      previous: l.nextActionAt?.toISOString() ?? null,
      due: due?.toISOString() ?? null,
      zone,
    });
    return true;
  });
}

export async function reserve(
  db: Database,
  a: Staff,
  id: string,
  version: number,
  slotId: string,
  zone: string,
  agreed: boolean,
) {
  if (!can(a.role, "leads.write") || agreed !== true || !Number.isSafeInteger(version) || slotId.length > 64)
    return false;
  const workspaceId = a.workspaceId;
  return db.transaction(async (tx) => {
    const row = await lockedLead(tx, workspaceId, id);
    if (!row?.allowed || row.c.timeZone !== zone) return false;
    if (row.l.version !== version) {
      const [prior] = await tx
        .select()
        .from(booking)
        .where(
          and(eq(booking.workspaceId, workspaceId), eq(booking.leadId, id), eq(booking.leadVersion, version)),
        );
      return !!prior && prior.timeZone === zone && slotId === `mock_slot_${prior.startsAt.toISOString()}`;
    }
    if (!canBook(row.l.stage)) return false;
    return !!(await bookSlot(
      tx,
      a,
      row,
      slotId,
      zone,
      "Prospect agreed to this time and time zone (simulation).",
    ));
  });
}

/**
 * Books one time for a locked lead and queues its confirmation. Callers have already checked
 * access, permission, stage and that the person agreed. Null when the time is not available.
 */
export async function bookSlot(
  tx: Executor,
  a: Actor,
  row: NonNullable<Awaited<ReturnType<typeof lockedLead>>>,
  slotId: string,
  zone: string,
  note: string,
) {
  const { workspaceId } = a;
  const { id, version } = row.l;
  // Pure in-process simulator only. PostgreSQL arbitrates reservations across instances.
  const ctx = context(workspaceId, `${id}:${version}`);
  const result = await new MockCalendarAdapter().reserveOrBook(ctx, { slotId, leadId: id, timeZone: zone });
  if (result.kind !== "success" || result.value.status !== "confirmed" || !result.value.simulated)
    return null;
  const startsAt = new Date(result.value.startUtc);
  if (+startsAt + 1800000 > Date.now() + week) return null;
  const [saved] = await tx
    .insert(booking)
    .values({
      workspaceId,
      leadId: id,
      leadVersion: version,
      providerId: result.value.bookingId,
      startsAt,
      timeZone: zone,
    })
    .onConflictDoNothing()
    .returning();
  if (!saved) return null;
  await tx
    .update(lead)
    .set({ stage: "booked", version: version + 1, nextActionAt: null })
    .where(row.scope);
  await log(tx, a, id, "booked", note, {
    from: row.l.stage,
    to: "booked",
    start: result.value.startUtc,
    zone,
    bookingId: saved.id,
  });
  await enqueueJob(tx, {
    type: "booking.confirm",
    workspaceId,
    payload: { bookingId: saved.id },
    dedupeKey: saved.id,
    correlationId: saved.id,
  });
  return saved;
}

// A local confirmation receipt is the entire simulated effect. No network or PII in the outbox.
export async function simulateConfirmation(db: Database, workspaceId: string, id: string) {
  return db.transaction(async (tx) => {
    const scope = and(eq(booking.workspaceId, workspaceId), eq(booking.id, id));
    const [found] = await tx.select({ leadId: booking.leadId }).from(booking).where(scope);
    if (!found) return false;
    // Lead first, then booking: the same order staff changes use, so they cannot deadlock.
    const row = await lockedLead(tx, workspaceId, found.leadId);
    const [b] = await tx.select().from(booking).where(scope).for("update");
    if (!b) return false;
    if (b.confirmation !== "queued") return true;
    const confirmation =
      row?.allowed && ["booked", "won"].includes(row.l.stage) && +b.startsAt > Date.now()
        ? "simulated"
        : "withheld";
    await tx.update(booking).set({ confirmation }).where(scope);
    const actor = { workspaceId, actorType: "worker" as const };
    const type = `confirmation.${confirmation}`;
    await tx.insert(activity).values({ ...actor, leadId: b.leadId, type, details: { bookingId: id } });
    await recordAudit(tx, { ...actor, action: type, targetType: "booking", targetId: id, correlationId: id });
    return true;
  });
}
