import { createHash } from "node:crypto";
import {
  type AnswerErrors,
  type Attribution,
  DEFAULT_LEAD_MAGNET_ID,
  type DeliveryStatus,
  type FormDefinition,
  formDefinitionSchema,
  type SubmissionRequest,
  validateSubmission,
} from "@leadops/domain";
import { and, desc, eq, gt, inArray, ne, notInArray, sql } from "drizzle-orm";
import type { Database, Executor } from "../client";
import { enqueueJob } from "../repositories/outbox";
import {
  activity,
  campaign,
  consentEvent,
  contact,
  delivery,
  formVersion,
  lead,
  submission,
  workspace,
} from "../schema";
import { assess } from "./crm";

/* ------------------------------------------------------------------------------------
 * Public funnel lookup
 * ---------------------------------------------------------------------------------- */

export interface PublishedFunnel {
  campaignId: string;
  workspaceId: string;
  slug: string;
  campaignName: string;
  /** Public brand name shown on the funnel. */
  workspaceName: string;
  formVersionId: string;
  formVersion: number;
  form: FormDefinition;
  artifact: string;
}

/** Returns the published campaign and its published form, or null (unknown/draft/archived). */
export async function getPublishedFunnel(db: Executor, slug: string): Promise<PublishedFunnel | null> {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)) return null;
  const rows = await db
    .select({
      campaignId: campaign.id,
      workspaceId: campaign.workspaceId,
      slug: campaign.slug,
      campaignName: campaign.name,
      workspaceName: workspace.name,
      formVersionId: formVersion.id,
      formVersion: formVersion.version,
      definition: formVersion.definition,
    })
    .from(campaign)
    .innerJoin(workspace, eq(workspace.id, campaign.workspaceId))
    .innerJoin(
      formVersion,
      and(eq(formVersion.workspaceId, campaign.workspaceId), eq(formVersion.id, campaign.formVersionId)),
    )
    .where(
      and(eq(campaign.slug, slug), eq(campaign.status, "published"), eq(formVersion.status, "published")),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    campaignId: row.campaignId,
    workspaceId: row.workspaceId,
    slug: row.slug,
    campaignName: row.campaignName,
    workspaceName: row.workspaceName,
    formVersionId: row.formVersionId,
    formVersion: row.formVersion,
    form: formDefinitionSchema.parse(row.definition),
    artifact: DEFAULT_LEAD_MAGNET_ID,
  };
}

/* ------------------------------------------------------------------------------------
 * Ingest
 * ---------------------------------------------------------------------------------- */

/** Stages after which a new submission starts a fresh lead instead of attaching. */
const CLOSED_STAGES = ["won", "lost", "disqualified"] as const;
/** Deliveries that count as "the guide was (or is being) sent" for the resend window. */
const SENT_OR_SENDING: DeliveryStatus[] = ["queued", "accepted", "delivered"];

export interface IngestInput {
  slug: string;
  request: SubmissionRequest;
  correlationId: string;
  /** Don't email the guide again if one was sent/queued for this contact within this window. */
  resendWindowHours: number;
  now?: Date;
}

export interface AcceptedSubmission {
  submissionId: string;
  leadId: string;
  submittedAt: Date;
  deliveryStatus: DeliveryStatus;
}

export type IngestResult =
  | ({ kind: "created" } & AcceptedSubmission)
  | ({ kind: "replayed" } & AcceptedSubmission)
  | { kind: "not_found" }
  | { kind: "form_version_mismatch"; currentVersion: number }
  | { kind: "invalid"; errors: AnswerErrors }
  | { kind: "idempotency_conflict" };

/** sha256 of the canonical (sorted-key) JSON of what identifies a submission. */
export function submissionRequestHash(request: Pick<SubmissionRequest, "formVersion" | "answers">): string {
  return createHash("sha256")
    .update(canonicalJson({ formVersion: request.formVersion, answers: request.answers }))
    .digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

async function advisoryLock(tx: Executor, key: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

/**
 * Validates and durably records a public funnel submission in one transaction:
 * contact (matched by normalized email, never auto-merged on conflict), lead (new, or the
 * contact's open lead for this campaign), immutable submission, consent grants, timeline
 * activity, guide delivery and its outbox job. Returns only after commit.
 *
 * Concurrency: an advisory lock on the idempotency key makes same-key retries see the
 * first commit (replay or 409); a second lock on the contact email serializes genuine
 * resubmissions so the resend window cannot be raced. Locks are always taken in that
 * order, so they cannot deadlock.
 */
export async function ingestSubmission(db: Database, input: IngestInput): Promise<IngestResult> {
  const funnel = await getPublishedFunnel(db, input.slug);
  if (!funnel) return { kind: "not_found" };
  const { request } = input;
  const requestHash = submissionRequestHash(request);
  const validation = validateSubmission(funnel.form, request.answers);

  return db.transaction(async (tx) => {
    await advisoryLock(tx, `submission-key:${funnel.workspaceId}:${request.idempotencyKey}`);
    const existing = await findByIdempotencyKey(tx, funnel.workspaceId, request.idempotencyKey);
    if (existing) {
      if (existing.requestHash !== requestHash) return { kind: "idempotency_conflict" } as const;
      return { kind: "replayed", ...existing } as const;
    }
    // Version and validation checks run after the replay check so a retry of an accepted
    // request always gets its original receipt, even if the form has since changed.
    if (request.formVersion !== funnel.formVersion) {
      return { kind: "form_version_mismatch", currentVersion: funnel.formVersion } as const;
    }
    if (!validation.ok) return { kind: "invalid", errors: validation.errors } as const;
    const { answers, normalized } = validation;
    const now = input.now ?? new Date();

    await advisoryLock(tx, `contact-email:${funnel.workspaceId}:${normalized.email}`);

    // --- Contact ---------------------------------------------------------------------
    const [found] = await tx
      .select()
      .from(contact)
      .where(and(eq(contact.workspaceId, funnel.workspaceId), eq(contact.emailNormalized, normalized.email)))
      .limit(1);
    let contactId: string;
    const conflicts: string[] = [];
    if (found) {
      contactId = found.id;
      if (normalized.phoneE164 && found.phoneE164 && normalized.phoneE164 !== found.phoneE164) {
        conflicts.push("phone_mismatch");
      }
    } else {
      const [created] = await tx
        .insert(contact)
        .values({
          workspaceId: funnel.workspaceId,
          fullName: normalized.fullName,
          emailNormalized: normalized.email,
          phoneE164: normalized.phoneE164,
          company: normalized.company,
          timeZone: normalized.timeZone,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: contact.id });
      if (!created) throw new Error("contact insert failed");
      contactId = created.id;
    }
    if (normalized.phoneE164) {
      const [sharedPhone] = await tx
        .select({ id: contact.id })
        .from(contact)
        .where(
          and(
            eq(contact.workspaceId, funnel.workspaceId),
            eq(contact.phoneE164, normalized.phoneE164),
            ne(contact.id, contactId),
          ),
        )
        .limit(1);
      if (sharedPhone) conflicts.push("phone_shared");
    }
    if (found) {
      // Fill gaps only; never overwrite what the contact already has.
      const fill = {
        ...(!found.phoneE164 && normalized.phoneE164 && !conflicts.includes("phone_shared")
          ? { phoneE164: normalized.phoneE164 }
          : {}),
        ...(!found.company && normalized.company ? { company: normalized.company } : {}),
        ...(!found.timeZone && normalized.timeZone ? { timeZone: normalized.timeZone } : {}),
        ...(conflicts.length > 0 && !found.identityConflict ? { identityConflict: true } : {}),
      };
      if (Object.keys(fill).length > 0) {
        await tx
          .update(contact)
          .set({ ...fill, updatedAt: now })
          .where(eq(contact.id, contactId));
      }
    } else if (conflicts.length > 0) {
      await tx.update(contact).set({ identityConflict: true }).where(eq(contact.id, contactId));
    }

    // --- Lead --------------------------------------------------------------------------
    const [openLead] = await tx
      .select({ id: lead.id })
      .from(lead)
      .where(
        and(
          eq(lead.workspaceId, funnel.workspaceId),
          eq(lead.contactId, contactId),
          eq(lead.campaignId, funnel.campaignId),
          notInArray(lead.stage, [...CLOSED_STAGES]),
        ),
      )
      .orderBy(desc(lead.createdAt))
      .limit(1);
    let leadId: string;
    if (openLead) {
      leadId = openLead.id;
      await tx
        .update(lead)
        .set({ version: sql`${lead.version} + 1`, updatedAt: now })
        .where(eq(lead.id, leadId));
    } else {
      const [created] = await tx
        .insert(lead)
        .values({
          workspaceId: funnel.workspaceId,
          contactId,
          campaignId: funnel.campaignId,
          source: "web_form",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: lead.id });
      if (!created) throw new Error("lead insert failed");
      leadId = created.id;
    }

    // --- Submission (immutable) -------------------------------------------------------
    const [sub] = await tx
      .insert(submission)
      .values({
        workspaceId: funnel.workspaceId,
        leadId,
        formVersionId: funnel.formVersionId,
        source: "web_form",
        idempotencyKey: request.idempotencyKey,
        requestHash,
        answers,
        normalized,
        attribution: request.attribution satisfies Attribution,
        submittedAt: now,
      })
      .returning({ id: submission.id, submittedAt: submission.submittedAt });
    if (!sub) throw new Error("submission insert failed");
    await assess(tx, funnel.workspaceId, leadId, sub.id);

    // --- Consent ledger: the guide request itself plus each purpose explicitly ticked.
    // Unticked boxes are not treated as revocations; revoking is an explicit action.
    const consentCopy = funnel.form.questions.find((q) => q.type === "consent");
    await tx.insert(consentEvent).values([
      {
        workspaceId: funnel.workspaceId,
        contactId,
        purpose: "guide_delivery" as const,
        action: "grant" as const,
        copyVersion: `${funnel.form.key}@v${funnel.formVersion}`,
        origin: "web_form",
        submissionId: sub.id,
        occurredAt: now,
      },
      ...normalized.consents.map((purpose) => ({
        workspaceId: funnel.workspaceId,
        contactId,
        purpose,
        action: "grant" as const,
        copyVersion: consentCopy?.type === "consent" ? consentCopy.copyVersion : "unknown",
        origin: "web_form",
        submissionId: sub.id,
        occurredAt: now,
      })),
    ]);

    // --- Guide delivery: skip if this contact was sent the guide within the window.
    const windowStart = new Date(now.getTime() - input.resendWindowHours * 3_600_000);
    const [recent] =
      input.resendWindowHours > 0
        ? await tx
            .select({ id: delivery.id })
            .from(delivery)
            .where(
              and(
                eq(delivery.workspaceId, funnel.workspaceId),
                eq(delivery.contactId, contactId),
                eq(delivery.artifact, funnel.artifact),
                inArray(delivery.status, SENT_OR_SENDING),
                gt(delivery.createdAt, windowStart),
              ),
            )
            .limit(1)
        : [];
    const deliveryStatus: DeliveryStatus = recent ? "skipped_duplicate" : "queued";
    const [del] = await tx
      .insert(delivery)
      .values({
        workspaceId: funnel.workspaceId,
        leadId,
        contactId,
        submissionId: sub.id,
        artifact: funnel.artifact,
        status: deliveryStatus,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: delivery.id });
    if (!del) throw new Error("delivery insert failed");
    if (deliveryStatus === "queued") {
      await enqueueJob(tx, {
        type: "guide.deliver",
        payload: { deliveryId: del.id },
        workspaceId: funnel.workspaceId,
        correlationId: input.correlationId,
        dedupeKey: `${del.id}:1`,
        runAt: now,
      });
    }

    // --- Timeline (safe, structured details only) -------------------------------------
    await tx.insert(activity).values([
      {
        workspaceId: funnel.workspaceId,
        leadId,
        type: openLead ? "lead.resubmitted" : "lead.submitted",
        actorType: "prospect" as const,
        details: {
          source: "web_form",
          campaignSlug: funnel.slug,
          formVersion: funnel.formVersion,
          submissionId: sub.id,
          guideDelivery: deliveryStatus,
        },
        occurredAt: now,
      },
      ...(conflicts.length > 0
        ? [
            {
              workspaceId: funnel.workspaceId,
              leadId,
              type: "contact.identity_conflict",
              actorType: "system" as const,
              details: { reasons: conflicts, submissionId: sub.id },
              occurredAt: now,
            },
          ]
        : []),
    ]);

    return {
      kind: "created",
      submissionId: sub.id,
      leadId,
      submittedAt: sub.submittedAt,
      deliveryStatus,
    } as const;
  });
}

async function findByIdempotencyKey(
  tx: Executor,
  workspaceId: string,
  idempotencyKey: string,
): Promise<(AcceptedSubmission & { requestHash: string }) | null> {
  const [row] = await tx
    .select({
      submissionId: submission.id,
      leadId: submission.leadId,
      submittedAt: submission.submittedAt,
      requestHash: submission.requestHash,
      deliveryStatus: delivery.status,
    })
    .from(submission)
    .leftJoin(delivery, eq(delivery.submissionId, submission.id))
    .where(and(eq(submission.workspaceId, workspaceId), eq(submission.idempotencyKey, idempotencyKey)))
    .limit(1);
  if (!row) return null;
  return { ...row, deliveryStatus: row.deliveryStatus ?? "queued" };
}

/* ------------------------------------------------------------------------------------
 * Receipt (public, token-scoped): safe status only, no PII.
 * ---------------------------------------------------------------------------------- */

export interface ReceiptStatus {
  submissionId: string;
  campaignSlug: string | null;
  submittedAt: Date;
  artifact: string;
  deliveryStatus: DeliveryStatus;
  simulated: boolean;
}

export async function getReceiptStatus(db: Executor, submissionId: string): Promise<ReceiptStatus | null> {
  const [row] = await db
    .select({
      submissionId: submission.id,
      campaignSlug: campaign.slug,
      submittedAt: submission.submittedAt,
      artifact: delivery.artifact,
      deliveryStatus: delivery.status,
      simulated: delivery.simulated,
    })
    .from(submission)
    .innerJoin(delivery, eq(delivery.submissionId, submission.id))
    .innerJoin(lead, and(eq(lead.workspaceId, submission.workspaceId), eq(lead.id, submission.leadId)))
    .leftJoin(campaign, and(eq(campaign.workspaceId, lead.workspaceId), eq(campaign.id, lead.campaignId)))
    .where(eq(submission.id, submissionId))
    .limit(1);
  return row ?? null;
}
