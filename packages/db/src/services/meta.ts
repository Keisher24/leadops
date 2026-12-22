import { createHash } from "node:crypto";
import {
  DEFAULT_LEAD_MAGNET_ID,
  formDefinitionSchema,
  mapSourceLead,
  sourceFieldMapSchema,
} from "@leadops/domain";
import type { FetchedLead, MetaLeadEvent } from "@leadops/integrations";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../client";
import { enqueueJob } from "../repositories/outbox";
import { campaign, formVersion, inboundEvent, leadSourceMapping, submission } from "../schema";
import { advisoryLock, recordSubmission, requestJson } from "./funnel";

export interface WebhookReceipt {
  accepted: number;
  duplicates: number;
  unmapped: number;
}

/**
 * Durably stores a verified notification and queues one job per new lead. The caller
 * acknowledges only after this commits. The page/form mapping alone selects the workspace.
 */
export async function receiveMetaEvents(
  db: Database,
  events: MetaLeadEvent[],
  correlationId: string,
): Promise<WebhookReceipt> {
  const receipt: WebhookReceipt = { accepted: 0, duplicates: 0, unmapped: 0 };
  if (!events.length) return receipt;
  return db.transaction(async (tx) => {
    const mappings = await tx
      .select()
      .from(leadSourceMapping)
      .where(
        and(
          eq(leadSourceMapping.provider, "meta"),
          eq(leadSourceMapping.active, true),
          inArray(leadSourceMapping.formId, [...new Set(events.map((e) => e.formId))]),
        ),
      );
    // A fixed insert order keeps two overlapping batches from deadlocking on the unique key.
    for (const event of [...events].sort((a, b) => (a.leadId < b.leadId ? -1 : 1))) {
      const mapping = mappings.find((m) => m.pageId === event.pageId && m.formId === event.formId);
      const [stored] = await tx
        .insert(inboundEvent)
        .values({
          provider: "meta",
          externalId: event.leadId,
          workspaceId: mapping?.workspaceId ?? null,
          mappingId: mapping?.id ?? null,
          reference: { pageId: event.pageId, formId: event.formId, createdTime: event.createdTime },
          state: mapping ? "received" : "unmapped",
        })
        .onConflictDoNothing()
        .returning({ id: inboundEvent.id });
      if (!stored) {
        receipt.duplicates++;
        continue;
      }
      if (!mapping) {
        receipt.unmapped++;
        continue;
      }
      await enqueueJob(tx, {
        type: "meta.ingest",
        payload: { eventId: stored.id },
        workspaceId: mapping.workspaceId,
        correlationId,
        dedupeKey: stored.id,
      });
      receipt.accepted++;
    }
    return receipt;
  });
}

/** Event waiting to be ingested, or null when it is missing or already settled. */
export async function loadMetaEvent(db: Database, workspaceId: string, eventId: string) {
  const [row] = await db
    .select()
    .from(inboundEvent)
    .where(and(eq(inboundEvent.workspaceId, workspaceId), eq(inboundEvent.id, eventId)));
  return row ?? null;
}

export async function failMetaEvent(db: Database, workspaceId: string, eventId: string, issue: string) {
  await db
    .update(inboundEvent)
    .set({ state: "failed", issues: [issue], processedAt: new Date() })
    .where(
      and(
        eq(inboundEvent.workspaceId, workspaceId),
        eq(inboundEvent.id, eventId),
        inArray(inboundEvent.state, ["received", "failed"]),
      ),
    );
}

export type MetaIngestResult = { ok: true; submissionId: string } | { ok: false; error: string };

/** Records a fetched native-form lead exactly once, through the same path as the web funnel. */
export async function ingestMetaLead(
  db: Database,
  input: {
    workspaceId: string;
    eventId: string;
    fetched: FetchedLead;
    correlationId: string;
    resendWindowHours?: number;
    now?: Date;
  },
): Promise<MetaIngestResult> {
  const { workspaceId, eventId, fetched } = input;
  return db.transaction(async (tx) => {
    const scope = and(eq(inboundEvent.workspaceId, workspaceId), eq(inboundEvent.id, eventId));
    const [event] = await tx.select().from(inboundEvent).where(scope).for("update");
    if (!event) return { ok: false, error: "event_not_found" } as const;
    if (event.state === "processed" && event.submissionId)
      return { ok: true, submissionId: event.submissionId } as const;
    if (fetched.externalId !== event.externalId || fetched.formId !== event.reference.formId)
      return { ok: false, error: "lead_mismatch" } as const;
    const [target] = await tx
      .select({ mapping: leadSourceMapping, campaign, form: formVersion })
      .from(leadSourceMapping)
      .innerJoin(campaign, eq(campaign.id, leadSourceMapping.campaignId))
      .innerJoin(formVersion, eq(formVersion.id, campaign.formVersionId))
      .where(
        and(
          eq(leadSourceMapping.workspaceId, workspaceId),
          sql`${leadSourceMapping.id} = ${event.mappingId}`,
          eq(leadSourceMapping.active, true),
          eq(campaign.status, "published"),
        ),
      );
    if (!target) return { ok: false, error: "mapping_inactive" } as const;
    const form = formDefinitionSchema.parse(target.form.definition);
    const mapped = mapSourceLead(form, sourceFieldMapSchema.parse(target.mapping.fieldMap), fetched);
    if (!mapped.ok) return { ok: false, error: mapped.issues[0] ?? "lead_invalid" } as const;

    const settle = async (submissionId: string) => {
      await tx
        .update(inboundEvent)
        .set({ state: "processed", issues: mapped.issues, submissionId, processedAt: new Date() })
        .where(scope);
      return { ok: true, submissionId } as const;
    };
    await advisoryLock(tx, `submission-external:${workspaceId}:meta:${event.externalId}`);
    const [existing] = await tx
      .select({ id: submission.id })
      .from(submission)
      .where(
        and(
          eq(submission.workspaceId, workspaceId),
          eq(submission.source, "meta_instant_form"),
          eq(submission.externalId, event.externalId),
        ),
      );
    if (existing) return settle(existing.id);

    const now = input.now ?? new Date();
    const recorded = await recordSubmission(tx, {
      workspaceId,
      campaignId: target.campaign.id,
      campaignSlug: target.campaign.slug,
      formVersionId: target.form.id,
      formKey: form.key,
      formVersion: target.form.version,
      artifact: target.mapping.offersGuide ? DEFAULT_LEAD_MAGNET_ID : null,
      source: "meta_instant_form",
      answers: mapped.answers,
      normalized: mapped.normalized,
      consents: mapped.consents,
      externalId: event.externalId,
      requestHash: createHash("sha256").update(requestJson(fetched.fields)).digest("hex"),
      attribution: { native: { provider: "meta", ...fetched.campaignRef } },
      // Provider time, but never in the future if clocks disagree.
      submittedAt: new Date(Math.min(+fetched.submittedAt, +now)),
      now,
      correlationId: input.correlationId,
      resendWindowHours: input.resendWindowHours ?? 24,
    });
    return settle(recorded.submissionId);
  });
}
