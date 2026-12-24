import { createHash } from "node:crypto";
import {
  can,
  classify,
  type Enrichment,
  enrichedQualification,
  evidenceStrength,
  fields,
  intakeSchema,
  isConsentMethod,
  isOfferedTimeZone,
  model,
  PAIN_RATINGS,
  PIPELINE_STAGES,
  type PipelineStage,
  policyDefinitionSchema,
  prompt,
  type Role,
  RUBRIC_REVISION,
  revision,
  type Segment,
  salesStage,
  segments,
  textAnswers,
  transitions,
} from "@leadops/domain";
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type { Database, Executor } from "../client";
import { recordAudit } from "../repositories/audit";
import { enqueueJob, replayDeadJob } from "../repositories/outbox";
import {
  activity,
  booking,
  campaign,
  consentEvent,
  contact,
  lead,
  membership,
  outboxJob,
  policyVersion,
  submission,
  user,
  voiceCall,
  workspace,
} from "../schema";

/** Version of the wording staff see when they record permission. Change it with the wording. */
const STAFF_CONSENT_VERSION = "staff-recorded-v1";
export type Staff = { workspaceId: string; userId: string; role: Role };
const scope = (ws: string, id: string) => and(eq(lead.workspaceId, ws), eq(lead.id, id));
export async function assess(db: Executor, ws: string, id: string, sub?: string) {
  const [r] = await db
    .select({
      definition: policyVersion.definition,
      version: policyVersion.version,
      formId: submission.formVersionId,
      previous: lead.enrichment,
      verified: lead.verified,
      conflict: contact.identityConflict,
      answers: submission.answers,
      submissionId: submission.id,
    })
    .from(lead)
    .innerJoin(campaign, eq(lead.campaignId, campaign.id))
    .innerJoin(policyVersion, eq(campaign.policyVersionId, policyVersion.id))
    .innerJoin(contact, eq(contact.id, lead.contactId))
    .innerJoin(submission, eq(submission.leadId, lead.id))
    .where(and(scope(ws, id), sub ? eq(submission.id, sub) : undefined))
    .orderBy(desc(submission.submittedAt), desc(submission.id))
    .limit(1);
  if (!r) return;
  const p = policyDefinitionSchema.parse(r.definition);
  const raw = r.answers as Record<string, unknown>;
  const answers = textAnswers(raw);
  const hash = createHash("sha256")
    .update(
      JSON.stringify({ revision, model, prompt, answers, policy: p.key, version: r.version, form: r.formId }),
    )
    .digest("hex");
  const same =
    r.previous?.hash === hash &&
    (r.previous.submissionId === r.submissionId || r.previous.status === "ready");
  const enrichment: Enrichment =
    same && r.previous
      ? { ...r.previous, submissionId: r.submissionId }
      : {
          status: answers.length ? "pending" : "empty",
          submissionId: r.submissionId,
          hash,
          revision,
          model,
          attempt: 0,
          evidence: [],
        };
  if (!same && answers.length)
    await enqueueJob(db, {
      type: "lead.enrich",
      payload: { leadId: id, submissionId: r.submissionId },
      workspaceId: ws,
      correlationId: r.submissionId,
      dedupeKey: `${r.submissionId}:${hash}`,
      maxAttempts: 3,
    });
  enrichment.evidence = enrichment.evidence.map((item) => {
    const kind = classify(item.source, item.quote);
    return { ...item, kind, strength: evidenceStrength(kind, item.quote) };
  });
  const assessment = {
    rubricRevision: RUBRIC_REVISION,
    ...enrichedQualification(p, raw, r.verified, r.conflict, enrichment.evidence),
    policy: `${p.key} v${r.version} · ${p.currency}`,
    submissionId: r.submissionId,
  };
  await db.update(lead).set({ assessment, enrichment, updatedAt: lead.updatedAt }).where(scope(ws, id));
}
export async function backfill(db: Database) {
  const needsReassessment = or(
    isNull(lead.enrichment),
    sql`${lead.assessment}->>'rubricRevision' is distinct from ${RUBRIC_REVISION}`,
  );
  let cursor: string | undefined;
  while (true) {
    const batch = await db
      .select({ id: lead.id, ws: lead.workspaceId })
      .from(lead)
      .where(and(needsReassessment, cursor ? gt(lead.id, cursor) : undefined))
      .orderBy(lead.id)
      .limit(100);
    if (!batch.length) return;
    for (const row of batch) {
      await db.transaction(async (tx) => {
        const [current] = await tx
          .select({ assessment: lead.assessment })
          .from(lead)
          .where(and(scope(row.ws, row.id), needsReassessment))
          .for("update");
        if (current) await assess(tx, row.ws, row.id, current.assessment?.submissionId);
      });
      cursor = row.id;
    }
  }
}
const allowed = (purpose: "human_follow_up" | "ai_calls") =>
  sql<boolean>`coalesce((select action='grant' from consent_event ce where ce.contact_id=${contact.id} and ce.workspace_id=${lead.workspaceId} and purpose=${sql.raw(`'${purpose}'`)} order by occurred_at desc,id desc limit 1),false) and not ${contact.suppressed} and not ${contact.identityConflict}`;
/** The team may contact this person. */
export const permission = allowed("human_follow_up");
/** An AI may call this person. Always a separate choice from team contact. */
export const aiPermission = allowed("ai_calls");
const segment = sql<Segment>`case when ${contact.identityConflict} then 'review' else coalesce(${lead.overrideSegment},${lead.assessment}->>'segment','review') end`;
/** Paging stops here so no request can scan arbitrarily deep; use views or search instead. */
export const MAX_QUEUE_PAGE = 499;
const COUNT_LIMIT = 1000;
function queueFilter(a: Staff, view: string, search: string, stage: string) {
  const filters: Record<string, ReturnType<typeof sql>> = {
    // Same meaning as `segment`, written so the partial index lead_hot_idx applies.
    hot: sql`not ${contact.identityConflict} and coalesce(${lead.overrideSegment},${lead.assessment}->>'segment','review')='qualified_now'`,
    review: sql`${segment}='review'`,
    nurture: sql`(${segment} in ('budget_limited','qualified_later') or ${lead.stage}='nurture')`,
    uncontacted: sql`${lead.stage}='new'`,
    due: sql`${lead.nextActionAt}<=now() and ${permission}`,
    scheduled: sql`${lead.nextActionAt} is not null and ${permission}`,
    booked: sql`${lead.stage}='booked'`,
    mine: sql`${lead.assignedUserId}=${a.userId}`,
  };
  return and(
    eq(lead.workspaceId, a.workspaceId),
    Object.hasOwn(filters, view) ? filters[view] : undefined,
    stage
      ? sql`${lead.stage}::text = any(${sql.param(PIPELINE_STAGES.filter((s) => salesStage(s) === stage))}::text[])`
      : undefined,
    search
      ? sql`strpos(lower(concat_ws(' ',${contact.fullName},${contact.company},${contact.emailNormalized})),lower(${search.slice(0, 120)}))>0`
      : undefined,
  );
}
/** Exact number of matches up to 1,000; `more` means there are at least that many. */
export async function queueTotal(db: Database, a: Staff, view = "", search = "", stage = "") {
  if (!can(a.role, "leads.read")) throw Error("Forbidden");
  const matches = db
    .select({ id: lead.id })
    .from(lead)
    .innerJoin(contact, eq(lead.contactId, contact.id))
    .where(queueFilter(a, view, search, stage))
    .limit(COUNT_LIMIT + 1)
    .as("matches");
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(matches);
  const n = row?.n ?? 0;
  return { total: Math.min(n, COUNT_LIMIT), more: n > COUNT_LIMIT };
}
export async function queue(db: Database, a: Staff, view = "", search = "", page = 0, stage = "") {
  if (!can(a.role, "leads.read")) throw Error("Forbidden");
  // NULLS LAST matches how the indexes are declared; a plain DESC cannot use them.
  const order = [
    ...(view === "hot"
      ? [sql`(${lead.assessment}->>'score')::int desc nulls last`, asc(lead.createdAt)]
      : []),
    ...(view === "due" ? [asc(lead.nextActionAt)] : []),
    ...(view === "hot" ? [] : [sql`${lead.createdAt} desc nulls last`]),
    lead.id,
  ];
  // Choose the page first, so per-lead subqueries run for its rows and not for skipped ones.
  const picked = db
    .select({ id: lead.id })
    .from(lead)
    .innerJoin(contact, eq(lead.contactId, contact.id))
    .where(queueFilter(a, view, search, stage))
    .orderBy(...order)
    .limit(21)
    .offset(Math.min(Math.max(page, 0), MAX_QUEUE_PAGE) * 20)
    .as("picked");
  return db
    .select({
      l: lead,
      c: contact,
      owner: user.name,
      permission,
      segment,
      nextNote: sql<
        string | null
      >`(select note from activity where lead_id=${lead.id} and workspace_id=${lead.workspaceId} and details->>'due' is not null order by occurred_at desc limit 1)`,
    })
    .from(lead)
    .innerJoin(picked, eq(picked.id, lead.id))
    .innerJoin(contact, eq(lead.contactId, contact.id))
    .leftJoin(user, eq(user.id, lead.assignedUserId))
    .orderBy(...order);
}
export async function detail(db: Database, a: Staff, id: string) {
  if (!can(a.role, "leads.read") || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return;
  const [row] = await db
    .select({
      l: lead,
      c: contact,
      permission,
      aiPermission,
      segment,
      campaign: campaign.name,
      owner: user.name,
      zone: workspace.timeZone,
    })
    .from(lead)
    .innerJoin(contact, eq(contact.id, lead.contactId))
    .innerJoin(workspace, eq(workspace.id, lead.workspaceId))
    .leftJoin(campaign, eq(campaign.id, lead.campaignId))
    .leftJoin(user, eq(user.id, lead.assignedUserId))
    .where(scope(a.workspaceId, id));
  if (!row) return;
  const history = await db
    .select({ event: activity, name: user.name })
    .from(activity)
    .leftJoin(user, eq(user.id, activity.actorUserId))
    .where(and(eq(activity.workspaceId, a.workspaceId), eq(activity.leadId, id)))
    .orderBy(desc(activity.occurredAt))
    .limit(100);
  const claims = await db
    .select()
    .from(submission)
    .where(and(eq(submission.workspaceId, a.workspaceId), eq(submission.leadId, id)))
    .orderBy(desc(submission.submittedAt))
    .limit(20);
  const team = await db
    .select({ id: user.id, name: user.name })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(and(eq(membership.workspaceId, a.workspaceId), eq(membership.role, "setter")));
  const [appointment] = await db
    .select()
    .from(booking)
    .where(and(eq(booking.workspaceId, a.workspaceId), eq(booking.leadId, id)))
    .orderBy(desc(booking.leadVersion))
    .limit(1);
  return { ...row, history, claims, team, appointment };
}
/** Staff, or the worker acting for an approved call. */
export type Actor = Staff | { workspaceId: string; worker: true };
export async function log(
  db: Executor,
  a: Actor,
  leadId: string,
  type: string,
  note: string | null,
  details: Record<string, string | null> = {},
) {
  const actor =
    "worker" in a
      ? { workspaceId: a.workspaceId, actorType: "worker" as const }
      : { workspaceId: a.workspaceId, actorType: "user" as const, actorUserId: a.userId };
  await db.insert(activity).values({ ...actor, leadId, type, note, details });
  await recordAudit(db, { ...actor, action: type, targetType: "lead", targetId: leadId, details });
}
export async function change(
  db: Database,
  a: Staff,
  id: string,
  version: number,
  kind: string,
  value: string,
  note: string,
) {
  if (
    !can(a.role, "leads.write") ||
    !note.trim() ||
    note.length > 1000 ||
    note.includes("\0") ||
    !Number.isSafeInteger(version)
  )
    return false;
  return db.transaction(async (tx) => {
    const [l] = await tx.select().from(lead).where(scope(a.workspaceId, id)).for("update");
    if (!l || l.version !== version) return false;
    const patch: Partial<typeof lead.$inferInsert> = { version: version + 1 };
    const details: Record<string, string | null> = {};
    if (kind === "retry") {
      const state = l.enrichment;
      if (!can(a.role, "outbox.replay") || !state || state.status !== "failed") return false;
      const [job] = await tx
        .select({ id: outboxJob.id })
        .from(outboxJob)
        .where(
          and(
            eq(outboxJob.workspaceId, a.workspaceId),
            eq(outboxJob.type, "lead.enrich"),
            eq(outboxJob.dedupeKey, `${state.submissionId}:${state.hash}`),
          ),
        );
      if (!job || !(await replayDeadJob(tx, job.id, a.workspaceId))) return false;
      patch.enrichment = { ...state, status: "pending", attempt: 0, error: undefined };
    } else if (kind === "stage") {
      if (!transitions[l.stage].includes(value as PipelineStage)) return false;
      if (["lost", "won", "disqualified"].includes(value)) patch.nextActionAt = null;
      if (l.stage === "booked") {
        const [current] = await tx
          .select({ id: booking.id, start: booking.startsAt })
          .from(booking)
          .where(and(eq(booking.workspaceId, a.workspaceId), eq(booking.leadId, id)))
          .orderBy(desc(booking.leadVersion))
          .limit(1);
        if (current && +current.start > Date.now()) {
          // Before the meeting only a decision can be recorded, not attendance.
          if (value !== "won" && value !== "lost") return false;
          if (value === "lost") {
            // Free the time for someone else. The history keeps what was booked.
            await tx
              .delete(booking)
              .where(and(eq(booking.workspaceId, a.workspaceId), eq(booking.id, current.id)));
            details.released = current.start.toISOString();
          }
        }
      }
      patch.stage = value as PipelineStage;
      details.from = l.stage;
      details.to = value;
    } else if (kind === "override") {
      if (value && !segments.includes(value as Segment)) return false;
      patch.overrideSegment = (value || null) as Segment | null;
      details.from = l.overrideSegment ?? l.assessment?.segment ?? null;
      details.to = value || "automatic";
      details.original = l.assessment?.segment ?? null;
    } else if (kind === "assign") {
      if (!can(a.role, "leads.assign")) return false;
      if (
        value &&
        !(
          await tx
            .select()
            .from(membership)
            .where(
              and(
                eq(membership.workspaceId, a.workspaceId),
                eq(membership.userId, value),
                eq(membership.role, "setter"),
              ),
            )
        ).length
      )
        return false;
      patch.assignedUserId = value || null;
      details.from = l.assignedUserId;
      details.to = value || null;
    } else if (kind === "claim") {
      if (l.assignedUserId) return false;
      patch.assignedUserId = a.userId;
    } else if (kind === "verify") {
      const [key, v] = value.split(":");
      if (
        !key ||
        !v ||
        !(
          fields.some((f) => f.id === key && f.options.some((o) => o.value === v)) ||
          (["impact", "obstacle"].includes(key) && ["yes", "no", ...PAIN_RATINGS].includes(v))
        )
      )
        return false;
      patch.verified = { ...l.verified, [key]: v };
      details.field = key;
      details.from = l.verified[key] ?? null;
      details.to = v;
    } else if (kind === "timezone") {
      if (!isOfferedTimeZone(value)) return false;
      const person = and(eq(contact.workspaceId, a.workspaceId), eq(contact.id, l.contactId));
      const [current] = await tx.select({ zone: contact.timeZone }).from(contact).where(person).for("update");
      if (!current || current.zone === value) return false;
      // Meetings and follow-ups are stored in UTC, so they keep their moment.
      await tx.update(contact).set({ timeZone: value, updatedAt: new Date() }).where(person);
      details.field = "timezone";
      details.from = current.zone;
      details.to = value;
    } else if (["permit", "revoke", "permit_ai", "revoke_ai"].includes(kind)) {
      const permit = kind.startsWith("permit");
      const purpose = kind.endsWith("_ai") ? "ai_calls" : "human_follow_up";
      if (permit && !isConsentMethod(value)) return false;
      const { contactId } = l;
      const { workspaceId } = a;
      // The contact lock orders this against bookings and edits on the person's other leads.
      const [person] = await tx
        .select({ suppressed: contact.suppressed, conflict: contact.identityConflict })
        .from(contact)
        .where(and(eq(contact.workspaceId, workspaceId), eq(contact.id, contactId)))
        .for("update");
      const [latest] = await tx
        .select({ action: consentEvent.action })
        .from(consentEvent)
        .where(
          and(
            eq(consentEvent.workspaceId, workspaceId),
            eq(consentEvent.contactId, contactId),
            eq(consentEvent.purpose, purpose),
          ),
        )
        .orderBy(desc(consentEvent.occurredAt), desc(consentEvent.id))
        .limit(1);
      const granted = latest?.action === "grant";
      if (!person || granted === permit) return false;
      // An opt-out is final here, and a conflicting identity must be settled first.
      if (permit && (person.suppressed || person.conflict)) return false;
      await tx.insert(consentEvent).values({
        workspaceId,
        contactId,
        purpose,
        action: permit ? "grant" : "revoke",
        copyVersion: STAFF_CONSENT_VERSION,
        origin: permit ? `staff.${value}` : "staff",
        actorUserId: a.userId,
        // Taken after the locks, so the latest decision always sorts last.
        occurredAt: new Date(),
      });
      if (permit) {
        details.field = "consent_method";
        details.from = null;
        details.to = value;
      } else {
        if (kind === "revoke") patch.nextActionAt = null;
        await cancelWaitingCalls(tx, workspaceId, contactId, "permission_removed");
      }
    } else if (kind === "suppress") {
      patch.nextActionAt = null;
      await tx
        .update(contact)
        .set({ suppressed: true })
        .where(and(eq(contact.workspaceId, a.workspaceId), eq(contact.id, l.contactId)));
      await cancelWaitingCalls(tx, a.workspaceId, l.contactId, "suppressed");
    } else if (kind !== "note") return false;
    await tx.update(lead).set(patch).where(scope(a.workspaceId, id));
    if (kind === "verify") await assess(tx, a.workspaceId, id, l.assessment?.submissionId);
    await log(tx, a, id, kind, note, details);
    return true;
  });
}
/** Stops AI calls that have not started. The caller holds the contact lock. */
export async function cancelWaitingCalls(tx: Executor, ws: string, contactId: string, reason: string) {
  await tx
    .update(voiceCall)
    .set({ status: "cancelled", reason, endedAt: new Date() })
    .where(
      and(
        eq(voiceCall.workspaceId, ws),
        inArray(voiceCall.status, ["requested", "approved"]),
        sql`${voiceCall.leadId} in (select id from lead where workspace_id = ${ws} and contact_id = ${contactId})`,
      ),
    );
}
/** Creates a contact, lead and submission without permission; null if the email already exists. */
export async function addContactLead(
  tx: Executor,
  workspaceId: string,
  target: { id: string; formVersionId: string },
  answers: Record<string, string | undefined> & { email: string },
  source: "manual" | "csv_import",
): Promise<string | null> {
  const [person] = await tx
    .insert(contact)
    .values({
      workspaceId,
      emailNormalized: answers.email,
      fullName: answers.full_name ?? "",
      company: answers.company,
    })
    .onConflictDoNothing({ target: [contact.workspaceId, contact.emailNormalized] })
    .returning({ id: contact.id });
  if (!person) return null;
  const [created] = await tx
    .insert(lead)
    .values({ workspaceId, contactId: person.id, campaignId: target.id, source })
    .returning({ id: lead.id });
  if (!created) throw Error("Lead insert failed");
  await tx.insert(submission).values({
    workspaceId,
    leadId: created.id,
    formVersionId: target.formVersionId,
    source,
    answers,
    normalized: { email: answers.email },
    requestHash: createHash("sha256").update(JSON.stringify(answers)).digest("hex"),
  });
  await assess(tx, workspaceId, created.id);
  return created.id;
}
export async function addRows(
  db: Database,
  a: Staff,
  rows: unknown[],
  source: "manual" | "csv_import",
  preview = false,
) {
  if (!can(a.role, "leads.write") || !rows.length || rows.length > 100)
    return "Expected 1–100 rows and write access.";
  const parsed = rows.map((r) => intakeSchema.safeParse(r));
  const emails = new Set<string>();
  for (const [i, r] of parsed.entries()) {
    if (
      !r.success ||
      Object.values(r.data).some(
        (v) => v && (/^[=+@-]/.test(v) || Array.from(v).some((ch) => ch.charCodeAt(0) < 32)),
      )
    )
      return `Row ${i + 1} has invalid or unsafe fields.`;
    if (emails.has(r.data.email)) return `Duplicate email on row ${i + 1}.`;
    emails.add(r.data.email);
  }
  try {
    return await db.transaction(async (tx) => {
      const workspaceId = a.workspaceId;
      const [c] = await tx
        .select()
        .from(campaign)
        .where(and(eq(campaign.workspaceId, workspaceId), eq(campaign.status, "published")))
        .orderBy(campaign.id)
        .limit(1);
      if (!c) return "No published campaign.";
      for (const [i, email] of [...emails].entries()) {
        if (
          (
            await tx
              .select({ id: contact.id })
              .from(contact)
              .where(and(eq(contact.workspaceId, workspaceId), eq(contact.emailNormalized, email)))
          ).length
        )
          return `Row ${i + 1} already exists. Search Leads to review it.`;
      }
      if (preview) return null;
      for (const r of parsed) {
        if (!r.success) throw Error("Invalid row");
        const answers = r.data;
        const id = await addContactLead(tx, workspaceId, c, answers, source);
        if (!id) throw Error("Duplicate contact");
        await log(tx, a, id, source, "Created without follow-up permission");
      }
      return null;
    });
  } catch {
    return "Could not save this batch. Check for duplicates and try again.";
  }
}
