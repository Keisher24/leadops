import { detail } from "@leadops/db";
import {
  answerLabel,
  answerRows,
  attributionRows,
  can,
  eventChange,
  eventDue,
  eventLabel,
  FACTOR_LABELS,
  fields,
  followUps,
  humanize,
  PAIN_RATINGS,
  SEGMENT_LABELS,
  STAGE_LABELS,
  salesStage,
  segments,
  sourceLabel,
  timeZoneLabel,
  transitions,
} from "@leadops/domain";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { moment } from "@/lib/format";
import { authorizeRequest } from "@/lib/server/actor";
import { getDb } from "@/lib/server/db";
import { update } from "../../actions";
import { CallPanel } from "./call-panel";
import { TimeZoneOptions, WorkPanel } from "./work-panel";

function Rows({ rows }: { rows: Array<{ id: string; label: string; text: string }> }) {
  return (
    <dl className="divide-y">
      {rows.map((r) => (
        <div key={r.id} className="grid grid-cols-[2fr_3fr] gap-3 py-2">
          <dt className="text-muted-foreground">{r.label}</dt>
          <dd>{r.text}</dd>
        </div>
      ))}
    </dl>
  );
}

const ACTORS: Record<string, string> = {
  prospect: "Prospect",
  worker: "Automatic",
  system: "Automatic",
  user: "Staff",
};
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const d = await authorizeRequest("leads.read");
  if (!d.ok) notFound();
  const r = await detail(getDb(), d.actor, (await params).id);
  if (!r) notFound();
  const { l, c, segment, history, claims, team } = r,
    s = l.assessment,
    q = await searchParams;
  const run = l.enrichment;
  return (
    <div className="space-y-5 text-sm [overflow-wrap:anywhere] [&_section]:rounded-xl [&_section]:border [&_section]:p-5 [&_h2]:mb-3 [&_h2]:text-base [&_h2]:font-semibold">
      <Link href="/app/leads" className="underline">
        ← All leads
      </Link>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{c.fullName}</h1>
        <p>
          {c.company} · {c.emailNormalized} {c.phoneE164}
        </p>
        <p className="mt-2 text-muted-foreground">
          {STAGE_LABELS[salesStage(l.stage)]} · {r.owner ?? "Unassigned"} · Human follow-up{" "}
          {c.suppressed ? "suppressed" : r.permission ? "permitted" : "blocked"} · {r.campaign} ·{" "}
          {c.timeZone ? timeZoneLabel(c.timeZone) : "Time zone unknown"}
        </p>
        <a
          href="#lead-actions"
          className="mt-3 inline-block font-medium text-primary underline underline-offset-4 md:hidden"
        >
          Jump to lead actions
        </a>
      </header>
      {q.error ? (
        <p role="alert">
          {q.error === "slot"
            ? "Booking unavailable. Check permission and choose a fresh time below."
            : q.error === "task"
              ? "Follow-up not saved. Check permission and use a future, unambiguous local time."
              : q.error === "call"
                ? "AI call not requested. Check what is missing under AI call."
                : "Change rejected. Refresh and check the current stage and reason."}
        </p>
      ) : q.saved ? (
        <p role="status">Change saved</p>
      ) : null}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-5">
          <section>
            <h2 className="flex justify-between">
              {SEGMENT_LABELS[segment]} <span>{s?.score} / 100</span>
            </h2>
            {c.identityConflict && <strong>Identity conflict · review required</strong>}
            {l.overrideSegment && (
              <p>
                Priority set by staff. Rules say {s ? SEGMENT_LABELS[s.segment].toLowerCase() : "unknown"}.
              </p>
            )}
            <p>{s?.reason}</p>
            <p className="my-2 text-xs text-muted-foreground">
              Scored by rules: {s?.policy} · {s?.rubricRevision ?? "rubric-v1"}
            </p>
            {s && (
              <dl className="divide-y">
                {Object.entries(FACTOR_LABELS).map(([factor, label]) => {
                  const key = factor as keyof typeof FACTOR_LABELS;
                  const question = {
                    budget: "business_budget",
                    timeline: "buy_timeline",
                    authority: "decision_authority",
                    impact: "impact",
                    obstacle: "obstacle",
                    fit: "",
                  }[key];
                  const missing = s.unknown.includes(question);
                  return (
                    <div key={key} className="grid grid-cols-[1fr_auto] gap-x-3 py-2">
                      <dt>
                        {label}
                        {key === "fit" && s.fitBreakdown && (
                          <span className="block text-xs text-muted-foreground">
                            Operating status {s.fitBreakdown.operating}/{s.fitBreakdown.operatingMax} · Goal
                            match {s.fitBreakdown.goal}/{s.fitBreakdown.goalMax}
                          </span>
                        )}
                      </dt>
                      <dd className="tabular-nums">
                        {missing
                          ? `Unknown / ${s.factorMaxima?.[key] ?? "—"}`
                          : `${s.factors[key]} / ${s.factorMaxima?.[key] ?? "—"}`}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
            {s?.unknown.length ? (
              <p className="mt-2 text-xs text-muted-foreground">
                The total counts supported points. Unknown criteria are provisional.
              </p>
            ) : null}
            {s?.unknown.length ? <p>Still unknown: {s.unknown.map(answerLabel).join(", ")}</p> : null}
          </section>
          <section>
            <h2>Written evidence</h2>
            {run?.status === "ready" ? (
              <>
                <p className="text-muted-foreground">Simulated text review · {run.revision}</p>
                {!run.evidence.length && <p>No supported statements found.</p>}
                {run.evidence.map((item) => (
                  <div key={`${item.source}-${item.quote}`} className="mt-4 border-l-2 border-primary pl-3">
                    <p className="font-medium">
                      {item.kind === "context" ? "Context only" : humanize(item.kind)} ·{" "}
                      {answerLabel(item.source)}
                    </p>
                    <blockquote className="mt-1">“{item.quote}”</blockquote>
                  </div>
                ))}
                <p className="mt-4 text-xs text-muted-foreground">
                  Quoted claims are unverified. Staff verification takes priority.
                </p>
              </>
            ) : (
              <p>
                {!run || run.status === "empty"
                  ? "No written answers to review."
                  : `Simulated text review ${run.status} · rules only. ${run.error?.replaceAll("_", " ") ?? ""} ${run.attempt ? `Attempt ${run.attempt} of 3.` : ""}`}
              </p>
            )}
          </section>
          <section>
            <h2>Verified facts</h2>
            {Object.keys(l.verified).length ? (
              <Rows rows={answerRows(l.verified)} />
            ) : (
              "Nothing confirmed by staff or on a call yet."
            )}
          </section>
          <section>
            <h2>Submitted answers</h2>
            {claims.map((x, i) => (
              <details key={x.id} open={!i}>
                <summary className="cursor-pointer">
                  {sourceLabel(x.source)} · {moment(x.submittedAt, r.zone)}
                </summary>
                <Rows rows={[...answerRows(x.answers), ...attributionRows(x.attribution)]} />
              </details>
            ))}
          </section>
        </div>
        <div id="lead-actions" className="scroll-mt-20 space-y-5">
          <WorkPanel actor={d.actor} row={r} />
          <CallPanel actor={d.actor} row={r} />
          {can(d.actor.role, "leads.write") && (
            <section>
              <h2>Update lead</h2>
              <form action={update.bind(null, l.id, l.version)} className="grid gap-3">
                <label>
                  Action
                  <select name="action" className="mt-1 block w-full rounded-lg border bg-background p-2">
                    <option value="note">Add note</option>
                    {run?.status === "failed" && can(d.actor.role, "outbox.replay") && (
                      <option value="retry">Retry text review</option>
                    )}
                    {!l.assignedUserId && <option value="claim">Claim lead</option>}
                    {r.permission && <option value="revoke">Remove permission to contact</option>}
                    {r.aiPermission && <option value="revoke_ai">Remove permission for AI calls</option>}
                    {!c.suppressed && <option value="suppress">Mark do not contact</option>}
                    {can(d.actor.role, "leads.assign") && (
                      <optgroup label="Assignment">
                        <option value="assign|">Unassign</option>
                        {team.map((t) => (
                          <option key={t.id} value={`assign|${t.id}`}>
                            Assign to {t.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Pipeline">
                      {(l.stage === "booked" && r.appointment && +r.appointment.startsAt > Date.now()
                        ? (["won", "lost"] as const)
                        : transitions[l.stage].filter(
                            (t) => !["verified_qualified", "disqualified", "attended", "nurture"].includes(t),
                          )
                      ).map((t) => (
                        <option key={t} value={`stage|${t}`}>
                          {t === "no_show"
                            ? "Record no-show"
                            : t === "new"
                              ? "Reopen lead"
                              : `Move to ${STAGE_LABELS[t]}`}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Priority">
                      {segments.map((t) => (
                        <option key={t} value={`override|${t}`}>
                          Override · {SEGMENT_LABELS[t]}
                        </option>
                      ))}
                      <option value="override|">Restore automatic ranking</option>
                    </optgroup>
                    <TimeZoneOptions prefix="Time zone · " />
                    {fields.map((f) => (
                      <optgroup key={f.id} label={f.label}>
                        {f.options.map((o) => (
                          <option key={o.value} value={`verify|${f.id}:${o.value}`}>
                            Verify {answerLabel(f.id).toLowerCase()} · {o.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    {(["obstacle", "impact"] as const).map((key) => (
                      <optgroup key={key} label={`Rate ${FACTOR_LABELS[key]} (staff verified)`}>
                        {PAIN_RATINGS.map((rating) => (
                          <option key={rating} value={`verify|${key}:${rating}`}>
                            {FACTOR_LABELS[key]} {rating}/10{rating === "0" ? " · none" : ""}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label htmlFor="note">
                  Note, reason or evidence
                  <Textarea id="note" required name="note" maxLength={1000} />
                </label>
                <Button type="submit">Save change</Button>
              </form>
            </section>
          )}
          <section>
            <h2>Conversation guide</h2>
            <p>May I ask a few questions about your marketing goals?</p>
            <ul className="mt-3 list-disc space-y-1 pl-4">
              {followUps(s?.unknown ?? [], s?.reason === "Budget conflicts with written answer").map(
                (question) => (
                  <li key={question}>{question}</li>
                ),
              )}
            </ul>
          </section>
          <section>
            <h2>History</h2>
            {history.map(({ event: e, name }) => {
              const change = eventChange(e.type, e.details);
              const due = eventDue(e.details);
              return (
                <article key={e.id} className="border-t py-3">
                  <strong>{eventLabel(e.type)}</strong> · {name ?? ACTORS[e.actorType] ?? "Automatic"}
                  <p className="text-xs text-muted-foreground">{moment(e.occurredAt, r.zone)}</p>
                  {change && <p className="mt-2">{change}</p>}
                  {due && <p className="mt-2">Next follow-up {moment(due, c.timeZone ?? r.zone)}</p>}
                  {e.note && <p className="mt-2 text-muted-foreground">{e.note}</p>}
                </article>
              );
            })}
          </section>
        </div>
      </div>
    </div>
  );
}
