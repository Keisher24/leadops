import { z } from "zod";

/**
 * Background job (outbox) contracts. Every job type declares a payload schema; the
 * worker validates payloads before running a handler and dead-letters invalid ones
 * without retrying. Payloads carry references (ids), never raw PII or free text.
 */

export const JOB_QUEUES = ["system", "ai", "email", "imports", "voice"] as const;
export type JobQueue = (typeof JOB_QUEUES)[number];

export const jobPayloadSchemas = {
  "booking.confirm": z.object({ bookingId: z.uuid() }).strict(),
  "lead.enrich": z.object({ leadId: z.uuid(), submissionId: z.uuid() }).strict(),
  /** Liveness probe for the job pipeline; no side effects. */
  "system.ping": z.object({ requestedBy: z.string().max(64).optional() }).strict(),
  /** Email the requested lead magnet for one delivery record. */
  "guide.deliver": z.object({ deliveryId: z.uuid() }).strict(),
  /** Fetch one native-form lead from the provider and record it. */
  "meta.ingest": z.object({ eventId: z.uuid() }).strict(),
  /** Commit the next chunk of a staged CSV import. */
  "import.process": z.object({ importId: z.uuid() }).strict(),
  /** Place one approved AI call. Every rule is checked again first. */
  "voice.call": z.object({ callId: z.uuid() }).strict(),
} as const;

export type JobType = keyof typeof jobPayloadSchemas;
export type JobPayload<T extends JobType> = z.infer<(typeof jobPayloadSchemas)[T]>;

export const JOB_TYPE_QUEUE: Record<JobType, JobQueue> = {
  "booking.confirm": "email",
  "lead.enrich": "ai",
  "system.ping": "system",
  "guide.deliver": "email",
  "meta.ingest": "imports",
  "import.process": "imports",
  "voice.call": "voice",
};

/**
 * Dead jobs an owner may replay from the dashboard. Both are idempotent and have no
 * outbound side effect. Guide emails and text review have their own guarded retries.
 */
export const REPLAYABLE_JOBS = ["meta.ingest", "import.process"] as const satisfies readonly JobType[];

export function isJobType(value: string): value is JobType {
  return Object.hasOwn(jobPayloadSchemas, value);
}

export type ParsedJob = { ok: true; type: JobType; payload: unknown } | { ok: false; reason: string };

export function parseJobPayload(type: string, payload: unknown): ParsedJob {
  if (!isJobType(type)) return { ok: false, reason: `unknown job type ${type}` };
  const result = jobPayloadSchemas[type].safeParse(payload);
  if (!result.success) {
    return { ok: false, reason: `invalid ${type} payload: ${result.error.issues[0]?.message}` };
  }
  return { ok: true, type, payload: result.data };
}
