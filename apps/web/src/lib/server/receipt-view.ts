import "server-only";
import { getReceiptStatus } from "@leadops/db";
import { DELIVERY_STATUS_LABELS, type DeliveryStatus, getLeadMagnet } from "@leadops/domain";
import { getDb } from "./db";
import { receiptSigner } from "./receipts";

export type ReceiptView =
  | {
      ok: true;
      token: string;
      campaignSlug: string | null;
      submittedAt: string;
      deliveryStatus: DeliveryStatus;
      statusLabel: string;
      simulated: boolean;
      guide: { id: string; title: string; demo: boolean; downloadPath: string } | null;
    }
  | { ok: false; reason: "invalid" | "expired" | "not_found" };

/** Token-scoped, PII-free view of one submission's guide status. */
export async function loadReceiptView(token: string, now = new Date()): Promise<ReceiptView> {
  const verified = receiptSigner().verify(token, now);
  if (!verified.ok) return { ok: false, reason: verified.reason === "expired" ? "expired" : "invalid" };
  const status = await getReceiptStatus(getDb(), verified.submissionId);
  if (!status) return { ok: false, reason: "not_found" };
  const guide = getLeadMagnet(status.artifact);
  return {
    ok: true,
    token,
    campaignSlug: status.campaignSlug,
    submittedAt: status.submittedAt.toISOString(),
    deliveryStatus: status.deliveryStatus,
    statusLabel: DELIVERY_STATUS_LABELS[status.deliveryStatus],
    simulated: status.simulated,
    guide: guide ? { id: guide.id, title: guide.title, demo: guide.demo, downloadPath: `/g/${token}` } : null,
  };
}
