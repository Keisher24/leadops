"use client";

import { DELIVERY_STATUS_LABELS, type DeliveryStatus } from "@leadops/domain";
import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import { useEffect, useState } from "react";

const POLL_MS = 2_000;
const MAX_POLLS = 30;

/** Live, truthful guide status for one receipt. Polls briefly while the email is queued. */
export function ReceiptStatus({
  token,
  initial,
  initialSimulated,
}: {
  token: string;
  initial: DeliveryStatus;
  initialSimulated: boolean;
}) {
  const [status, setStatus] = useState<DeliveryStatus>(initial);
  const [simulated, setSimulated] = useState(initialSimulated);

  useEffect(() => {
    if (status !== "queued") return;
    let polls = 0;
    let cancelled = false;
    const timer = setInterval(async () => {
      polls++;
      if (polls > MAX_POLLS) {
        clearInterval(timer);
        return;
      }
      try {
        const response = await fetch(`/api/v1/receipts/${encodeURIComponent(token)}`, { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as {
          receipt?: { deliveryStatus: DeliveryStatus; simulated: boolean };
        };
        if (!cancelled && body.receipt) {
          setStatus(body.receipt.deliveryStatus);
          setSimulated(body.receipt.simulated);
        }
      } catch {
        // Transient network error: keep the last known status.
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [status, token]);

  const problem = status === "failed" || status === "needs_review";
  const Icon = problem ? CircleAlert : status === "queued" ? Clock : CircleCheck;
  return (
    <p role="status" aria-live="polite" className="flex items-start gap-2 text-sm">
      <Icon
        aria-hidden="true"
        className={problem ? "mt-0.5 size-4 shrink-0 text-warning" : "mt-0.5 size-4 shrink-0 text-primary"}
      />
      <span>
        <span className="font-medium">
          Email status: {DELIVERY_STATUS_LABELS[status]}
          {simulated && " (simulated)"}.
        </span>{" "}
        <span className="text-muted-foreground">
          {status === "queued" && "This usually takes a few seconds."}
          {status === "accepted" &&
            (simulated
              ? "No real email was sent in this demo; use the download below."
              : "Check your inbox (and spam folder) in a minute or two.")}
          {status === "delivered" && "It should be in your inbox."}
          {status === "skipped_duplicate" &&
            "We emailed you this guide recently, so we did not send it again."}
          {problem &&
            "We could not confirm the email. Use the download below. The team can see this and can resend it."}
        </span>
      </span>
    </p>
  );
}
