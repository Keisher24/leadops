import { z } from "zod";
import { attributionSchema, EMPTY_ATTRIBUTION } from "./attribution";

/** Request body for POST /api/v1/funnels/:slug/submissions. */
export const submissionRequestSchema = z
  .object({
    /** Client-generated once per form session; retries reuse it. */
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/, "16-128 URL-safe characters"),
    formVersion: z.number().int().positive(),
    answers: z
      .record(z.string().max(80), z.unknown())
      .refine((a) => Object.keys(a).length <= 80, "too many answers"),
    attribution: attributionSchema.default(EMPTY_ATTRIBUTION),
    /** Honeypot: hidden from people, often filled by bots. Must be empty. */
    website: z.string().max(500).optional(),
  })
  .strict();

export type SubmissionRequest = z.infer<typeof submissionRequestSchema>;

/** Maximum accepted request body, in bytes. */
export const MAX_SUBMISSION_BYTES = 32 * 1024;

export const DELIVERY_STATUSES = [
  "queued",
  "accepted",
  "delivered",
  "failed",
  "needs_review",
  "skipped_duplicate",
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** Prospect-facing wording: truthful about what we know, never claims delivery early. */
export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  queued: "Queued for sending",
  accepted: "Sent",
  delivered: "Delivered",
  failed: "Could not be emailed",
  needs_review: "Sending is being checked",
  skipped_duplicate: "Already sent recently",
};

/** Staff-facing wording for the CRM: precise about what the provider confirmed. */
export const DELIVERY_STATUS_STAFF_LABELS: Record<DeliveryStatus, string> = {
  queued: "Queued",
  accepted: "Accepted by provider",
  delivered: "Delivered",
  failed: "Failed",
  needs_review: "Needs review",
  skipped_duplicate: "Not resent (sent recently)",
};
