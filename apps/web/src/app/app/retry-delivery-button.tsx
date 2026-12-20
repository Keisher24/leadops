"use client";

import { Loader2, RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Re-queues one failed or needs-review guide email (server re-checks role and state). */
export function RetryDeliveryButton({ deliveryId, leadName }: { deliveryId: string; leadName: string }) {
  const router = useRouter();
  const [state, setState] = useState<{ kind: "idle" | "pending" } | { kind: "error"; message: string }>({
    kind: "idle",
  });

  async function retry() {
    setState({ kind: "pending" });
    try {
      const response = await fetch(`/api/v1/deliveries/${deliveryId}/retry`, { method: "POST" });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(body.error?.message ?? `Request failed (${response.status})`);
      }
      setState({ kind: "idle" });
      router.refresh();
    } catch (error) {
      setState({ kind: "error", message: error instanceof Error ? error.message : "Request failed" });
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        size="sm"
        onClick={retry}
        disabled={state.kind === "pending"}
        className="max-sm:h-9"
      >
        {state.kind === "pending" ? (
          <Loader2 className="animate-spin" aria-hidden="true" />
        ) : (
          <RotateCw aria-hidden="true" />
        )}
        Resend<span className="sr-only"> guide to {leadName}</span>
      </Button>
      {state.kind === "error" && (
        <span role="alert" className="text-xs text-destructive">
          {state.message}
        </span>
      )}
    </div>
  );
}
