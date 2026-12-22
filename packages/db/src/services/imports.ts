import { can, mappingProblem, parseCsv, REPLAYABLE_JOBS, validateImportRow } from "@leadops/domain";
import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { Database, Executor } from "../client";
import { recordAudit } from "../repositories/audit";
import { enqueueJob, replayDeadJob } from "../repositories/outbox";
import { activity, campaign, contact, importBatch, importRow, lead, outboxJob } from "../schema";
import { addContactLead, type Staff } from "./crm";

/** Rows committed per transaction. Small enough to stay far inside the job lease. */
export const IMPORT_CHUNK = 100;
const DRAFT_TTL_MS = 24 * 3_600_000;

export interface ImportStatus {
  id: string;
  state: "draft" | "running" | "completed";
  totalRows: number;
  counts: { ready: number; invalid: number; duplicate: number; imported: number };
  /** First problems in file order; counts always cover every row. */
  problems: Array<{ row: number; kind: "invalid" | "duplicate"; message: string }>;
  /** True when the background job gave up and an owner must resume it. */
  stalled: boolean;
  createdAt: Date;
  completedAt: Date | null;
}

type StageResult = { ok: true; id: string } | { ok: false; error: string };

/** Validates a whole file and stages it as a draft. No contact or lead is created. */
export async function stageImport(
  db: Database,
  a: Staff,
  input: { csv: string; mapping: Array<string | null> },
): Promise<StageResult> {
  if (!can(a.role, "leads.write")) return { ok: false, error: "Your role cannot import leads." };
  const file = parseCsv(input.csv);
  if (!file.ok) return file;
  const problem = mappingProblem(file.header, input.mapping);
  if (problem) return { ok: false, error: problem };

  const firstSeen = new Map<string, number>();
  const rows: Array<Omit<typeof importRow.$inferInsert, "importId" | "workspaceId">> = [];
  for (const [i, values] of file.rows.entries()) {
    const rowNumber = i + 2;
    const result = validateImportRow(input.mapping, values);
    if (!result.ok) {
      rows.push({ rowNumber, state: "invalid", error: result.error });
      continue;
    }
    const email = result.data.email ?? "";
    const earlier = firstSeen.get(email);
    if (earlier) rows.push({ rowNumber, state: "duplicate", error: `Same email as row ${earlier}.` });
    else {
      firstSeen.set(email, rowNumber);
      rows.push({ rowNumber, state: "ready", data: result.data });
    }
  }

  return db.transaction(async (tx) => {
    const { workspaceId } = a;
    // Abandoned drafts hold contact details: drop them instead of keeping them forever.
    await tx
      .delete(importBatch)
      .where(
        and(
          eq(importBatch.workspaceId, workspaceId),
          eq(importBatch.state, "draft"),
          lt(importBatch.createdAt, new Date(Date.now() - DRAFT_TTL_MS)),
        ),
      );
    const [target] = await tx
      .select({ id: campaign.id })
      .from(campaign)
      .where(and(eq(campaign.workspaceId, workspaceId), eq(campaign.status, "published")))
      .orderBy(campaign.id)
      .limit(1);
    if (!target) return { ok: false, error: "Publish a campaign before importing leads." } as const;
    const known = await tx
      .select({ email: contact.emailNormalized })
      .from(contact)
      .where(
        and(
          eq(contact.workspaceId, workspaceId),
          sql`${contact.emailNormalized} = any(${sql.param([...firstSeen.keys()])}::text[])`,
        ),
      );
    const existing = new Set(known.map((k) => k.email));
    const [batch] = await tx
      .insert(importBatch)
      .values({ workspaceId, campaignId: target.id, createdByUserId: a.userId, totalRows: rows.length })
      .returning({ id: importBatch.id });
    if (!batch) throw new Error("import insert failed");
    const staged = rows.map((row) => {
      const duplicate = row.data && existing.has(row.data.email ?? "");
      return {
        ...row,
        ...(duplicate && {
          state: "duplicate" as const,
          data: null,
          error: "Already a contact. Search Leads to review it.",
        }),
        workspaceId,
        importId: batch.id,
      };
    });
    for (let i = 0; i < staged.length; i += 1000)
      await tx.insert(importRow).values(staged.slice(i, i + 1000));
    return { ok: true, id: batch.id } as const;
  });
}

const enqueueChunk = (tx: Executor, workspaceId: string, importId: string, after: number) =>
  enqueueJob(tx, {
    type: "import.process",
    payload: { importId },
    workspaceId,
    correlationId: importId,
    dedupeKey: `${importId}:${after}`,
  });

/** Starts the background commit. Repeated calls are harmless. */
export async function startImport(db: Database, a: Staff, id: string): Promise<boolean> {
  if (!can(a.role, "leads.write")) return false;
  return db.transaction(async (tx) => {
    const scope = and(eq(importBatch.workspaceId, a.workspaceId), eq(importBatch.id, id));
    const [batch] = await tx.select().from(importBatch).where(scope).for("update");
    if (!batch) return false;
    if (batch.state !== "draft") return true;
    const [ready] = await tx
      .select({ row: importRow.rowNumber })
      .from(importRow)
      .where(and(eq(importRow.importId, id), eq(importRow.state, "ready")))
      .limit(1);
    if (!ready) return false;
    await tx.update(importBatch).set({ state: "running", startedAt: new Date() }).where(scope);
    await enqueueChunk(tx, a.workspaceId, id, 0);
    await recordAudit(tx, {
      workspaceId: a.workspaceId,
      actorType: "user",
      actorUserId: a.userId,
      action: "import.started",
      targetType: "import_batch",
      targetId: id,
      details: { rows: batch.totalRows },
    });
    return true;
  });
}

/**
 * Commits the next chunk and queues the one after it in the same transaction. A crash
 * therefore repeats at most one uncommitted chunk and can never import a row twice.
 */
export async function processImportChunk(db: Database, workspaceId: string, id: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const scope = and(eq(importBatch.workspaceId, workspaceId), eq(importBatch.id, id));
    const [batch] = await tx.select().from(importBatch).where(scope).for("update");
    if (!batch) return false;
    if (batch.state !== "running") return true;
    const rows = await tx
      .select()
      .from(importRow)
      .where(and(eq(importRow.importId, id), eq(importRow.state, "ready")))
      .orderBy(asc(importRow.rowNumber))
      .limit(IMPORT_CHUNK);
    const [target] = await tx.select().from(campaign).where(eq(campaign.id, batch.campaignId));
    if (!target) return false;
    // Same lock the funnel takes per email. Sorted, so two imports cannot deadlock.
    const emails = rows.map((r) => `contact-email:${workspaceId}:${r.data?.email}`).sort();
    for (const key of emails)
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
    for (const row of rows) {
      const leadId = row.data
        ? await addContactLead(
            tx,
            workspaceId,
            target,
            row.data as Record<string, string> & { email: string },
            "csv_import",
          )
        : null;
      if (leadId)
        await tx.insert(activity).values({
          workspaceId,
          leadId,
          type: "csv_import",
          actorType: batch.createdByUserId ? "user" : "worker",
          actorUserId: batch.createdByUserId,
          note: "Created without follow-up permission",
          details: { importId: id, row: row.rowNumber },
        });
      await tx
        .update(importRow)
        .set({
          state: leadId ? "imported" : "duplicate",
          error: leadId ? null : "Became a contact before this row was imported.",
          data: null,
        })
        .where(and(eq(importRow.importId, id), eq(importRow.rowNumber, row.rowNumber)));
    }
    const last = rows.at(-1);
    if (last && rows.length === IMPORT_CHUNK) await enqueueChunk(tx, workspaceId, id, last.rowNumber);
    else await tx.update(importBatch).set({ state: "completed", completedAt: new Date() }).where(scope);
    return true;
  });
}

export async function importStatus(db: Database, a: Staff, id: string): Promise<ImportStatus | null> {
  if (!can(a.role, "leads.write")) return null;
  const [batch] = await db
    .select()
    .from(importBatch)
    .where(and(eq(importBatch.workspaceId, a.workspaceId), eq(importBatch.id, id)));
  if (!batch) return null;
  const [groups, problems, dead] = await Promise.all([
    db
      .select({ state: importRow.state, count: sql<number>`count(*)::int` })
      .from(importRow)
      .where(eq(importRow.importId, id))
      .groupBy(importRow.state),
    db
      .select({ row: importRow.rowNumber, kind: importRow.state, message: importRow.error })
      .from(importRow)
      .where(and(eq(importRow.importId, id), inArray(importRow.state, ["invalid", "duplicate"])))
      .orderBy(asc(importRow.rowNumber))
      .limit(50),
    db
      .select({ id: outboxJob.id })
      .from(outboxJob)
      .where(
        and(
          eq(outboxJob.workspaceId, a.workspaceId),
          eq(outboxJob.state, "dead"),
          eq(outboxJob.type, "import.process"),
          eq(outboxJob.correlationId, id),
        ),
      )
      .limit(1),
  ]);
  const counts = { ready: 0, invalid: 0, duplicate: 0, imported: 0 };
  for (const g of groups) counts[g.state] = g.count;
  return {
    id,
    state: batch.state,
    totalRows: batch.totalRows,
    counts,
    problems: problems.map((p) => ({
      row: p.row,
      kind: p.kind === "invalid" ? "invalid" : "duplicate",
      message: p.message ?? "",
    })),
    stalled: batch.state === "running" && dead.length > 0,
    createdAt: batch.createdAt,
    completedAt: batch.completedAt,
  };
}

/** Owner recovery: requeues dead jobs that are idempotent and send nothing outside. */
export async function replayFailedJobs(db: Database, a: Staff): Promise<number> {
  if (!can(a.role, "outbox.replay")) return 0;
  return db.transaction(async (tx) => {
    const jobs = await tx
      .select({ id: outboxJob.id })
      .from(outboxJob)
      .where(
        and(
          eq(outboxJob.workspaceId, a.workspaceId),
          eq(outboxJob.state, "dead"),
          inArray(outboxJob.type, [...REPLAYABLE_JOBS]),
        ),
      )
      .orderBy(desc(outboxJob.createdAt))
      .limit(500);
    let replayed = 0;
    for (const job of jobs) if (await replayDeadJob(tx, job.id, a.workspaceId)) replayed++;
    if (replayed)
      await recordAudit(tx, {
        workspaceId: a.workspaceId,
        actorType: "user",
        actorUserId: a.userId,
        action: "outbox.replayed",
        targetType: "outbox_job",
        details: { count: replayed },
      });
    return replayed;
  });
}

export const EXPORT_COLUMNS = [
  "full_name",
  "company",
  "email",
  "phone",
  "stage",
  "segment",
  "score",
  "source",
  "follow_up_permission",
  "created_at",
] as const;

/** Reads one page of the owner export. Free text, notes and evidence are never included. */
export async function exportPage(db: Database, a: Staff, after: string | null, limit = 1000) {
  if (!can(a.role, "leads.export")) return [];
  return db
    .select({
      id: lead.id,
      full_name: contact.fullName,
      company: contact.company,
      email: contact.emailNormalized,
      phone: contact.phoneE164,
      stage: lead.stage,
      segment: sql<string>`case when ${contact.identityConflict} then 'review' else coalesce(${lead.overrideSegment}, ${lead.assessment}->>'segment', 'review') end`,
      score: sql<string | null>`${lead.assessment}->>'score'`,
      source: lead.source,
      follow_up_permission: sql<boolean>`not ${contact.suppressed} and coalesce((select action = 'grant' from consent_event ce where ce.contact_id = ${contact.id} and ce.workspace_id = ${lead.workspaceId} and purpose = 'human_follow_up' order by occurred_at desc, id desc limit 1), false)`,
      created_at: lead.createdAt,
    })
    .from(lead)
    .innerJoin(contact, eq(contact.id, lead.contactId))
    .where(and(eq(lead.workspaceId, a.workspaceId), after ? gt(lead.id, after) : undefined))
    .orderBy(asc(lead.id))
    .limit(limit);
}
