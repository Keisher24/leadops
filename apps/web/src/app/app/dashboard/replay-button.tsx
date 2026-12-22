"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function ReplayButton() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  async function replay() {
    setState("busy");
    const response = await fetch("/api/v1/jobs/replay", { method: "POST" }).catch(() => null);
    setState(response?.ok ? "done" : "error");
    if (response?.ok) router.refresh();
  }
  return (
    <span className="flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={state === "busy"} onClick={replay}>
        Retry failed jobs
      </Button>
      <span role="status" className="text-xs">
        {state === "done" ? "Queued again." : state === "error" ? "Could not retry." : ""}
      </span>
    </span>
  );
}
