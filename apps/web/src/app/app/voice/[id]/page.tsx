import { type CallDecision, callDetail } from "@leadops/db";
import { answerLabel, answerText, callBlockLabel, can } from "@leadops/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { moment } from "@/lib/format";
import { authorizeRequest } from "@/lib/server/actor";
import { getDb } from "@/lib/server/db";
import { decide } from "../../actions";
import { callResult, clock } from "../result";
import { RefreshWhileOpen } from "./refresh";

export const metadata: Metadata = { title: "AI call" };

type Detail = NonNullable<Awaited<ReturnType<typeof callDetail>>>;
type Event = Detail["events"][number];

const REASONS: Record<string, string> = {
  cancelled_by_staff: "Cancelled by staff.",
  permission_removed: "Permission was removed.",
  number_changed: "Their phone number changed after the request.",
  practice_needs_simulator: "Practice runs only work with the simulator.",
  interrupted: "The call was cut off on our side, so its result is unknown.",
  timeout: "The phone provider did not confirm what happened.",
  provider_rejected: "The phone provider refused the call.",
  ai_calls_only: "They declined AI calls. Your team may still contact them.",
  asked: "They asked for a person.",
  unsure: "The AI could not be sure, so it handed over.",
  complaint: "They were unhappy. Please handle this personally.",
  time_limit: "The call reached its time limit.",
  no_times: "No offered time suited them.",
};
const REFUSED: Record<string, string> = {
  no_clear_yes: "Not booked: no clear yes",
  slot_taken: "Not booked: someone else took that time",
  read_back_first: "Not booked: the time was not read back",
  not_offered: "No meeting offered: outside the target profile or budget",
  already_verified: "Kept the answer staff had confirmed",
};

/** One plain line for each thing the system did during the call. */
function toolLine({ tool, args, result }: Event): string | null {
  if (!result) return null;
  if (!result.ok) return REFUSED[result.error] ?? `Refused: ${result.error.replaceAll("_", " ")}`;
  switch (tool) {
    case "record_answer": {
      const question = String(args?.question);
      return `Saved ${answerLabel(question).toLowerCase()}: ${answerText(question, args?.value)}`;
    }
    case "list_times":
      return result.times?.length ? "Checked the calendar" : "Checked the calendar: nothing free";
    case "book_time":
      return `Booked ${result.label}`;
    case "opt_out":
      return args?.scope === "ai" ? "Stopped AI calls" : "Marked do not contact";
    case "request_human":
      return "Handed over to the team";
    default:
      return null;
  }
}

function Decision({
  id,
  what,
  children,
  main = false,
}: {
  id: string;
  what: CallDecision;
  children: React.ReactNode;
  main?: boolean;
}) {
  return (
    <form action={decide.bind(null, id, what)}>
      <Button type="submit" variant={main ? "default" : "outline"}>
        {children}
      </Button>
    </form>
  );
}

export default async function Page({ params, searchParams }: PageProps<"/app/voice/[id]">) {
  const d = await authorizeRequest("leads.read");
  if (!d.ok) notFound();
  const r = await callDetail(getDb(), d.actor, (await params).id);
  if (!r) notFound();
  const { call, events, blocks, opens } = r;
  const zone = r.zone ?? r.workspaceZone;
  const approve = can(d.actor.role, "calls.approve");
  const write = can(d.actor.role, "leads.write");
  const later = !!opens && +opens > Date.now() + 1000;
  const reason = call.reason && (REASONS[call.reason] ?? callBlockLabel(call.reason));
  const facts: Array<[string, string]> = [
    ["Phone", call.toPhone],
    ["Requested by", r.requestedBy ?? "Former staff"],
    ...(r.decidedBy
      ? ([[call.status === "declined" ? "Declined by" : "Approved by", r.decidedBy]] as Array<
          [string, string]
        >)
      : []),
    ...(call.startedAt ? ([["Started", moment(call.startedAt, zone)]] as Array<[string, string]>) : []),
    ...(call.durationSeconds ? ([["Length", clock(call.durationSeconds)]] as Array<[string, string]>) : []),
    ...(r.scenario ? ([["Practice lead", r.scenario]] as Array<[string, string]>) : []),
  ];
  return (
    <div className="space-y-5 text-sm [overflow-wrap:anywhere] [&_section]:rounded-xl [&_section]:border [&_section]:p-5 [&_h2]:mb-3 [&_h2]:text-base [&_h2]:font-semibold">
      <Link href="/app/voice" className="underline">
        ← All calls
      </Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">AI call to {r.name}</h1>
        <p className="flex flex-wrap items-center gap-2">
          <Badge>{callResult(call)}</Badge>
          <Badge variant="outline">Simulated · no phone rings</Badge>
          <Link href={`/app/leads/${call.leadId}`} className="underline underline-offset-4">
            Open lead
          </Link>
        </p>
        {reason && <p className="text-muted-foreground">{reason}</p>}
      </header>
      {(await searchParams).error && (
        <p role="alert">That did not go through. The call may have changed, so check its status below.</p>
      )}
      <RefreshWhileOpen
        active={
          call.status === "in_progress" ||
          (call.status === "approved" && !!call.scheduledFor && +call.scheduledFor < Date.now() + 60_000)
        }
      />
      <div className="grid gap-5 md:grid-cols-[3fr_2fr]">
        <section className="order-2 md:order-1">
          <h2>Transcript</h2>
          {events.length ? (
            <ol className="space-y-3">
              {events.map((e) => {
                if (e.kind === "tool") {
                  const text = toolLine(e);
                  return text ? (
                    <li key={e.seq} className="border-l-2 border-primary pl-3 text-xs font-medium">
                      {text}
                    </li>
                  ) : null;
                }
                const ai = e.kind === "said";
                return (
                  <li key={e.seq} className={ai ? "pr-8" : "pl-8"}>
                    <p className="mb-1 text-xs text-muted-foreground">
                      {ai ? "AI assistant" : r.name} ·{" "}
                      <span className="tabular-nums">{clock(e.atSecond)}</span>
                    </p>
                    <p className={`rounded-lg p-3 ${ai ? "bg-muted" : "border"}`}>{e.text}</p>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-muted-foreground">
              {call.status === "completed"
                ? "Nobody spoke on this call."
                : "The conversation will appear here."}
            </p>
          )}
        </section>
        <div className="order-1 space-y-5 md:order-2">
          {call.status === "requested" && (
            <section>
              <h2>{approve ? "Approve this call?" : "Waiting for an owner"}</h2>
              {blocks.length ? (
                <>
                  <p>It cannot go ahead:</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {blocks.map((b) => (
                      <li key={b}>{callBlockLabel(b)}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-muted-foreground">
                  They agreed to AI calls and to contact from the team.{" "}
                  {later && opens
                    ? `It is outside calling hours, so it would run ${moment(opens, zone)}.`
                    : "It would run straight away."}{" "}
                  Everything is checked again before it starts.
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {approve && !blocks.length && (
                  <Decision id={call.id} what="approve" main>
                    {later ? "Approve for calling hours" : "Approve call"}
                  </Decision>
                )}
                {approve && !blocks.length && later && (
                  <Decision id={call.id} what="practice">
                    Run practice call now
                  </Decision>
                )}
                {approve && (
                  <Decision id={call.id} what="decline">
                    Decline
                  </Decision>
                )}
                {write && !approve && (
                  <Decision id={call.id} what="cancel">
                    Cancel request
                  </Decision>
                )}
              </div>
            </section>
          )}
          {call.status === "approved" && (
            <section>
              <h2>Planned</h2>
              <p>{call.scheduledFor ? moment(call.scheduledFor, zone) : "Soon"}</p>
              {write && (
                <div className="mt-4">
                  <Decision id={call.id} what="cancel">
                    Cancel call
                  </Decision>
                </div>
              )}
            </section>
          )}
          {call.status === "needs_review" && (
            <section>
              <h2>Check what happened</h2>
              <p className="text-muted-foreground">
                The person may have been reached, so this call is not tried again automatically. It counts as
                one of their attempts.
              </p>
              {approve && (
                <div className="mt-4">
                  <Decision id={call.id} what="close">
                    I checked, close it
                  </Decision>
                </div>
              )}
            </section>
          )}
          <section>
            <h2>Details</h2>
            <dl className="divide-y">
              {facts.map(([label, value]) => (
                <div key={label} className="grid grid-cols-[2fr_3fr] gap-3 py-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
