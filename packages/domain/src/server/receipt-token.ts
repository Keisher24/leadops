import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * Opaque, signed receipt tokens for the confirmation page and guide download link.
 * Stateless (re-derivable for idempotent replays), scoped to one submission, expiring,
 * and contain no PII. Key is derived from a dedicated secret with HKDF.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ReceiptVerification =
  | { ok: true; submissionId: string; expiresAt: Date }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

export interface ReceiptSigner {
  sign(submissionId: string, expiresAt: Date): string;
  verify(token: string, now?: Date): ReceiptVerification;
}

export function createReceiptSigner(secret: string): ReceiptSigner {
  if (secret.length < 32) throw new Error("receipt signing secret must be at least 32 characters");
  const key = Buffer.from(hkdfSync("sha256", secret, "leadops", "receipt-token-v1", 32));
  const mac = (payload: string) => createHmac("sha256", key).update(payload).digest("base64url");

  return {
    sign(submissionId, expiresAt) {
      if (!UUID.test(submissionId)) throw new Error("submissionId must be a UUID");
      const exp = Math.floor(expiresAt.getTime() / 1000);
      const payload = `r1.${submissionId}.${exp}`;
      return `${payload}.${mac(payload)}`;
    },
    verify(token, now = new Date()) {
      if (typeof token !== "string" || token.length > 200) return { ok: false, reason: "malformed" };
      const parts = token.split(".");
      if (parts.length !== 4 || parts[0] !== "r1") return { ok: false, reason: "malformed" };
      const [, submissionId = "", expRaw = "", signature = ""] = parts;
      if (!UUID.test(submissionId) || !/^\d{1,12}$/.test(expRaw)) return { ok: false, reason: "malformed" };
      const expected = Buffer.from(mac(`r1.${submissionId}.${expRaw}`));
      const given = Buffer.from(signature);
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
        return { ok: false, reason: "bad_signature" };
      }
      const expiresAt = new Date(Number(expRaw) * 1000);
      if (expiresAt.getTime() <= now.getTime()) return { ok: false, reason: "expired" };
      return { ok: true, submissionId, expiresAt };
    },
  };
}

/** How long a confirmation/download link stays valid after submission. */
export const RECEIPT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
