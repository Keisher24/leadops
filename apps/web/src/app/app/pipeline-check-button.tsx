"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

type State =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "queued"; jobId: string }
  | { kind: "error"; message: string };

/** Owner-only: enqueues a no-op job to verify the outbox -> worker pipeline end to end. */
export function PipelineCheckButton() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "idle" });

  async function run() {
    setState({ kind: "pending" });
    try {
      const response = await fetch("/api/v1/system/ping", { method: "POST" });
      const body = (await response.json()) as { jobId?: string; error?: { message: string } };
      if (!response.ok || !body.jobId)
        throw new Error(body.error?.message ?? `Request failed (${response.status})`);
      setState({ kind: "queued", jobId: body.jobId });
      router.refresh();
    } catch (error) {
      setState({ kind: "error", message: error instanceof Error ? error.message : "Request failed" });
    }
  }

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <div className="flex items-center gap-3">
        <Button variant="outline" onClick={run} disabled={state.kind === "pending"} className="max-sm:h-10">
          {state.kind === "pending" && <Loader2 className="animate-spin" aria-hidden="true" />}
          Run pipeline check
        </Button>
        <span className="text-xs text-muted-foreground">Queues a no-op job; no external side effects.</span>
      </div>
      <p role="status" aria-live="polite" className="text-xs">
        {state.kind === "queued" && (
          <span>
            Queued job <code className="font-mono">{state.jobId.slice(0, 8)}</code>. Refresh to see the worker
            pick it up.
          </span>
        )}
        {state.kind === "error" && <span className="text-destructive">{state.message}</span>}
      </p>
    </div>
  );
}
