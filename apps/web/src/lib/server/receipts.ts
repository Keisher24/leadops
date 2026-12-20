import "server-only";
import { createReceiptSigner, RECEIPT_TTL_MS, type ReceiptSigner } from "@leadops/domain/server";
import { env } from "./env";

let signer: ReceiptSigner | undefined;

export function receiptSigner(): ReceiptSigner {
  signer ??= createReceiptSigner(env().RECEIPT_SIGNING_SECRET);
  return signer;
}

/** Deterministic per submission, so an idempotent replay returns the identical token. */
export function receiptTokenFor(submissionId: string, submittedAt: Date): string {
  return receiptSigner().sign(submissionId, new Date(submittedAt.getTime() + RECEIPT_TTL_MS));
}
