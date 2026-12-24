import { listCalls } from "@leadops/db";
import { CALL_RULES, can } from "@leadops/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { moment } from "@/lib/format";
import { authorizeRequest } from "@/lib/server/actor";
import { getDb } from "@/lib/server/db";
import { callResult, clock } from "./result";

export const metadata: Metadata = { title: "Voice" };

type Row = Awaited<ReturnType<typeof listCalls>>["waiting"][number];

function Calls({ rows }: { rows: Row[] }) {
  return (
    <ul className="divide-y rounded-xl border text-sm [overflow-wrap:anywhere]">
      {rows.map(({ call, name, company, zone, workspaceZone, requestedBy }) => (
        <li key={call.id} className="grid gap-1 p-4 sm:grid-cols-[2fr_2fr_2fr] sm:gap-3">
          <div>
            <Link href={`/app/voice/${call.id}`} className="font-semibold underline underline-offset-4">
              {name}
            </Link>
            <p className="text-muted-foreground">{company}</p>
          </div>
          <div>
            <Badge
              variant={
                call.outcome === "booked" || call.status === "requested" || call.status === "needs_review"
                  ? "default"
                  : "secondary"
              }
            >
              {callResult(call)}
            </Badge>
            {call.durationSeconds ? (
              <span className="ml-2 text-muted-foreground tabular-nums">{clock(call.durationSeconds)}</span>
            ) : null}
          </div>
          <div className="text-muted-foreground">
            <p>
              {call.status === "approved" && call.scheduledFor
                ? `Planned ${moment(call.scheduledFor, zone ?? workspaceZone)}`
                : moment(call.startedAt ?? call.createdAt, zone ?? workspaceZone)}
            </p>
            <p>Requested by {requestedBy ?? "former staff"}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function Page() {
  const d = await authorizeRequest("leads.read");
  if (!d.ok) notFound();
  const { waiting, past } = await listCalls(getDb(), d.actor);
  const toApprove = waiting.filter((r) => r.call.status === "requested");
  const open = waiting.filter((r) => r.call.status !== "requested");
  return (
    <>
      <header className="space-y-1">
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          Voice <Badge variant="outline">Simulated · no phone rings</Badge>
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {can(d.actor.role, "calls.approve") ? "You approve" : "An owner approves"} each AI call. Calls run
          on weekdays from {CALL_RULES.startHour} am to {CALL_RULES.endHour - 12} pm on the lead’s clock, at
          most {CALL_RULES.maxAttempts} per person.
        </p>
      </header>
      <section className="space-y-3">
        <h2 className="font-semibold">Waiting for approval</h2>
        {toApprove.length ? (
          <Calls rows={toApprove} />
        ) : (
          <p className="rounded-xl border p-5 text-sm text-muted-foreground">
            Nothing to approve. Request a call from the AI call box on a{" "}
            <Link href="/app/leads" className="underline underline-offset-4">
              lead’s page
            </Link>
            .
          </p>
        )}
      </section>
      {open.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Planned or in progress</h2>
          <Calls rows={open} />
        </section>
      )}
      <section className="space-y-3">
        <h2 className="font-semibold">Recent calls</h2>
        {past.length ? (
          <Calls rows={past} />
        ) : (
          <p className="rounded-xl border p-5 text-sm text-muted-foreground">No finished calls yet.</p>
        )}
      </section>
    </>
  );
}
