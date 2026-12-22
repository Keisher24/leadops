"use client";
import type { ImportStatus } from "@leadops/db";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const n = (value: number) => value.toLocaleString("en-US");
const leads = (count: number) => `${n(count)} ${count === 1 ? "lead" : "leads"}`;

export function ImportProgress({ initial }: { initial: ImportStatus }) {
  const [status, setStatus] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { counts, state, stalled } = status;

  useEffect(() => {
    if (state !== "running") return;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/v1/imports/${initial.id}`);
        if (!response.ok) throw new Error();
        setStatus((await response.json()).import);
        setError("");
      } catch {
        setError("Progress is unavailable right now. The import continues in the background.");
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [state, initial.id]);

  async function start() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/imports/${initial.id}/start`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message);
      setStatus(body.import);
    } catch (e) {
      setError((e instanceof Error && e.message) || "Could not start the import. Try again.");
    }
    setBusy(false);
  }

  const toAdd = counts.ready + counts.imported;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        {state === "draft" ? "Review import" : state === "running" ? "Importing" : "Import complete"}
      </h1>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border text-sm sm:grid-cols-4">
        {[
          ["Rows in file", status.totalRows],
          [state === "draft" ? "Ready to add" : "Added", state === "draft" ? counts.ready : counts.imported],
          ["Duplicates", counts.duplicate],
          ["Need fixing", counts.invalid],
        ].map(([label, value]) => (
          <div key={label} className="bg-background p-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{n(Number(value))}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col items-start gap-3 text-sm" aria-live="polite">
        {state === "draft" &&
          (counts.ready ? (
            <>
              <p>
                Duplicates and rows that need fixing are left out. Added leads have no follow-up permission.
              </p>
              <Button disabled={busy} onClick={start}>
                Import {leads(counts.ready)}
              </Button>
            </>
          ) : (
            <p>No rows can be added. Fix the file and try again.</p>
          ))}
        {state === "running" && (
          <>
            <progress className="h-2 w-full max-w-lg accent-primary" value={counts.imported} max={toAdd}>
              {counts.imported} of {toAdd}
            </progress>
            <p>
              {stalled
                ? "Stopped after repeated errors. An owner can retry failed jobs from the dashboard; finished rows are kept."
                : `${n(counts.imported)} of ${n(toAdd)} added. You can leave this page.`}
            </p>
          </>
        )}
        {state === "completed" && (
          <p>
            {leads(counts.imported)} added.{" "}
            <Link className="font-medium underline" href="/app/leads">
              Open Leads
            </Link>
          </p>
        )}
        {error && (
          <p role="alert" className="font-medium text-destructive">
            {error}
          </p>
        )}
      </div>
      {status.problems.length > 0 && (
        <section className="text-sm">
          <h2 className="mb-2 text-lg font-semibold">Rows left out</h2>
          <ul className="divide-y rounded-xl border">
            {status.problems.map((p) => (
              <li key={p.row} className="flex gap-4 p-3">
                <span className="w-20 shrink-0 font-medium tabular-nums">Row {n(p.row)}</span>
                <span>{p.message}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-muted-foreground">
            Row 1 is the header; blank lines are not counted.
            {counts.invalid + counts.duplicate > status.problems.length &&
              ` Showing the first ${status.problems.length}.`}
          </p>
        </section>
      )}
    </>
  );
}
