import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/**
 * Meta leadgen webhook parsing. Contract checked 2026-12-22 against
 * developers.facebook.com/docs/graph-api/webhooks/getting-started (and /webhooks-for-leadgen).
 */

/** Documented batch maximum is 1000 updates per notification. */
export const META_MAX_EVENTS = 1000;
export const META_MAX_BYTES = 1024 * 1024;

const sha = (value: string) => createHash("sha256").update(value).digest();

/** Answers the subscription handshake: returns the challenge to echo, or null to refuse. */
export function metaChallenge(params: URLSearchParams, verifyToken: string): string | null {
  const given = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (params.get("hub.mode") !== "subscribe" || !given || !challenge) return null;
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(challenge)) return null;
  return timingSafeEqual(sha(given), sha(verifyToken)) ? challenge : null;
}

export function signMetaPayload(body: Uint8Array, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(body).digest("hex")}`;
}

/** Checks X-Hub-Signature-256 over the exact bytes received, before any parsing. */
export function verifyMetaSignature(body: Uint8Array, header: string | null, appSecret: string): boolean {
  if (!header || !/^sha256=[0-9a-f]{64}$/i.test(header)) return false;
  const expected = Buffer.from(signMetaPayload(body, appSecret).slice(7), "hex");
  return timingSafeEqual(expected, Buffer.from(header.slice(7), "hex"));
}

const id = z.string().regex(/^\d{1,30}$/);
const leadgen = z.object({
  leadgen_id: id,
  page_id: id,
  form_id: id,
  created_time: z.coerce.number().int().positive(),
});
const envelope = z.object({
  object: z.literal("page"),
  entry: z.array(
    z.object({ changes: z.array(z.object({ field: z.string(), value: z.unknown() })).default([]) }),
  ),
});

export interface MetaLeadEvent {
  leadId: string;
  pageId: string;
  formId: string;
  /** Unix seconds. */
  createdTime: number;
}

/**
 * Extracts leadgen events and ignores other subscribed fields. Meta's example sends ids as
 * JSON numbers; real ids exceed 2^53, so they are read as text before JSON.parse can
 * round them to a different lead.
 */
export function parseMetaEvents(body: string): { ok: true; events: MetaLeadEvent[] } | { ok: false } {
  let json: unknown;
  try {
    json = JSON.parse(body.replace(/("(?:leadgen_id|page_id|form_id)"\s*:\s*)(\d+)/g, '$1"$2"'));
  } catch {
    return { ok: false };
  }
  const parsed = envelope.safeParse(json);
  if (!parsed.success) return { ok: false };
  const events = new Map<string, MetaLeadEvent>();
  for (const change of parsed.data.entry.flatMap((e) => e.changes)) {
    if (change.field !== "leadgen") continue;
    const value = leadgen.safeParse(change.value);
    if (!value.success) return { ok: false };
    const v = value.data;
    events.set(v.leadgen_id, {
      leadId: v.leadgen_id,
      pageId: v.page_id,
      formId: v.form_id,
      createdTime: v.created_time,
    });
  }
  return events.size > META_MAX_EVENTS ? { ok: false } : { ok: true, events: [...events.values()] };
}
