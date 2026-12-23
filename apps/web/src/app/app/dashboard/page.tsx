import {
  type Alert,
  type AnalyticsFilter,
  analyticsOptions,
  getAlerts,
  getAnalytics,
  type Rate,
  validFilter,
} from "@leadops/db";
import { can, PIPELINE_STAGES, STAGE_LABELS } from "@leadops/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ScrollRegion } from "@/components/scroll-region";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { authorizeRequest } from "@/lib/server/actor";
import { getDb } from "@/lib/server/db";
import { env } from "@/lib/server/env";
import { DailyChart } from "./daily-chart";
import { ReplayButton } from "./replay-button";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

const n = (value: number) => value.toLocaleString("en-US");
const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function duration(seconds: number | null) {
  if (seconds === null) return "N/A";
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172_800) return `${(seconds / 3600).toFixed(1)} h`;
  return `${(seconds / 86_400).toFixed(1)} days`;
}

const ALERTS: Record<Alert["code"], (count: number) => string> = {
  worker_down: () => "The background worker is not running. New work is safe but waiting.",
  queue_lag: (c) => `Background work is ${n(c)} min behind.`,
  jobs_failed: (c) => `${n(c)} import or Meta lead ${c === 1 ? "job" : "jobs"} stopped after errors.`,
  guide_uncertain: (c) => `${n(c)} guide ${c === 1 ? "email has" : "emails have"} an uncertain outcome.`,
  guide_failed: (c) => `${n(c)} guide ${c === 1 ? "email" : "emails"} could not be sent.`,
  ai_failed: (c) => `${n(c)} written ${c === 1 ? "answer needs" : "answers need"} a manual review.`,
};

function RateRow({ label, detail, rate }: { label: string; detail: string; rate: Rate }) {
  const percent = rate.of ? (rate.count / rate.of) * 100 : null;
  return (
    <tr className="border-b last:border-0">
      <th scope="row" className="py-2.5 pr-3 text-left font-normal">
        <span className="font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </th>
      <td className="py-2.5 pr-3 text-right whitespace-nowrap text-muted-foreground tabular-nums">
        {rate.of === null ? "Not measured" : `${n(rate.count)} of ${n(rate.of)}`}
      </td>
      <td className="w-16 py-2.5 text-right font-semibold tabular-nums">
        {percent === null ? "N/A" : `${percent.toFixed(percent > 0 && percent < 10 ? 1 : 0)}%`}
      </td>
    </tr>
  );
}

export default async function Page({ searchParams }: PageProps<"/app/dashboard">) {
  const d = await authorizeRequest("metrics.read");
  if (!d.ok) notFound();
  const db = getDb();
  const [options, query] = await Promise.all([analyticsOptions(db, d.actor), searchParams]);
  const read = (key: string) => (typeof query[key] === "string" ? query[key] : "");
  const fallback = { from: addDays(options.today, -29), to: options.today };
  const asked: AnalyticsFilter = {
    from: read("from") || fallback.from,
    to: read("to") || fallback.to,
    campaignId: read("campaign") || undefined,
    assignee: read("assignee") || undefined,
  };
  const valid = validFilter(asked);
  const filter: AnalyticsFilter = valid ? asked : fallback;
  const [data, alerts] = await Promise.all([getAnalytics(db, d.actor, filter), getAlerts(db, d.actor)]);
  if (!data) notFound();
  const { cohort, visits } = data;
  // Visits only exist from the day counting began, so an impossible rate means incomplete data.
  const visitRate: Rate =
    visits && visits.submissions <= visits.visits
      ? { count: visits.submissions, of: visits.visits }
      : { count: visits?.submissions ?? 0, of: null };
  const maxStage = Math.max(1, ...Object.values(cohort.byStage));

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          {d.actor.isDemoWorkspace && "Synthetic demo data · "}days in {options.timeZone.replaceAll("_", " ")}
        </p>
      </div>

      <form
        className="flex flex-wrap items-end gap-3 text-sm [&_label]:grid [&_label]:gap-1"
        action="/app/dashboard"
      >
        <label htmlFor="from">
          From
          <Input id="from" type="date" name="from" defaultValue={filter.from} max={options.today} />
        </label>
        <label htmlFor="to">
          To
          <Input id="to" type="date" name="to" defaultValue={filter.to} max={options.today} />
        </label>
        <label htmlFor="campaign">
          Campaign
          <NativeSelect id="campaign" name="campaign" defaultValue={filter.campaignId ?? ""}>
            <NativeSelectOption value="">All campaigns</NativeSelectOption>
            {options.campaigns.map((c) => (
              <NativeSelectOption key={c.id} value={c.id}>
                {c.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label htmlFor="assignee">
          Assigned to
          <NativeSelect id="assignee" name="assignee" defaultValue={filter.assignee ?? ""}>
            <NativeSelectOption value="">Anyone</NativeSelectOption>
            <NativeSelectOption value="none">Unassigned</NativeSelectOption>
            {options.team.map((u) => (
              <NativeSelectOption key={u.id} value={u.id}>
                {u.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Button type="submit">Apply</Button>
      </form>
      {!valid && (
        <p role="alert" className="text-sm font-medium text-destructive">
          Those dates are not valid. Use a range of one year or less. Showing the last 30 days.
        </p>
      )}

      {alerts.length > 0 && (
        <section aria-label="Needs attention" className="rounded-xl border text-sm">
          <h2 className="border-b px-4 py-3 font-medium">Needs attention</h2>
          <ul className="divide-y">
            {alerts.map((a) => (
              <li key={a.code} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Badge variant={a.severity === "critical" ? "destructive" : "warning"}>
                  {a.severity === "critical" ? "Urgent" : "Check"}
                </Badge>
                <span className="min-w-0 flex-1">{ALERTS[a.code](a.count)}</span>
                {a.replayable && can(d.actor.role, "outbox.replay") && <ReplayButton />}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Leads created</CardTitle>
            <CardDescription>
              <span className="text-2xl font-semibold text-foreground tabular-nums">{n(cohort.leads)}</span>{" "}
              in this period, all sources
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DailyChart days={cohort.byDay} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Conversion</CardTitle>
            <CardDescription>Leads created in this period, followed to today.</CardDescription>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <caption className="sr-only">Conversion rates with counts</caption>
              <thead className="sr-only">
                <tr>
                  <th scope="col">Step</th>
                  <th scope="col">Count</th>
                  <th scope="col">Rate</th>
                </tr>
              </thead>
              <tbody>
                <RateRow label="Submitted" detail="Web submissions per web visit" rate={visitRate} />
                <RateRow
                  label="Qualified"
                  detail="Of leads with enough information"
                  rate={cohort.qualified}
                />
                <RateRow label="Booked" detail="Of qualified leads" rate={cohort.booked} />
                <RateRow label="Attended" detail="Of all booked leads" rate={cohort.attended} />
                <RateRow label="Won" detail="Of attended meetings" rate={cohort.won} />
              </tbody>
            </table>
            {visitRate.of === null && (
              <p className="mt-3 text-xs text-muted-foreground">
                {visits
                  ? "Visits were not counted for all of this period."
                  : "Visits cannot be split by assignee."}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Where those leads are now</CardTitle>
            <CardDescription>
              {n(cohort.wonTotal)} won in total, with or without a recorded meeting.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <caption className="sr-only">Current stage of leads created in this period</caption>
              <tbody>
                {PIPELINE_STAGES.map((stage) => (
                  <tr key={stage}>
                    <th scope="row" className="w-40 py-1 pr-3 text-left font-normal">
                      {STAGE_LABELS[stage]}
                    </th>
                    <td className="w-12 py-1 pr-3 text-right font-medium tabular-nums">
                      {n(cohort.byStage[stage])}
                    </td>
                    <td className="py-1" aria-hidden="true">
                      <div
                        className="h-2 rounded-r-sm bg-primary"
                        style={{ width: `${(cohort.byStage[stage] / maxStage) * 100}%` }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Speed and workload</CardTitle>
            <CardDescription>
              First contact covers this period’s leads. Activity covers any lead.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[1fr_auto] gap-y-2.5 [&_dd]:pl-4 text-sm [&_dd]:text-right [&_dd]:font-medium [&_dd]:tabular-nums">
              <dt>First contact, median</dt>
              <dd>{duration(cohort.firstContact.p50Seconds)}</dd>
              <dt>First contact, 90th percentile</dt>
              <dd>{duration(cohort.firstContact.p90Seconds)}</dd>
              <dt className="text-muted-foreground">Leads with a recorded contact</dt>
              <dd>
                {n(cohort.firstContact.measured)} of {n(cohort.leads)}
              </dd>
              <dt className="border-t pt-2.5">Contact attempts in period</dt>
              <dd className="border-t pt-2.5">{n(data.activity.contactAttempts)}</dd>
              <dt>Meetings booked in period</dt>
              <dd>{n(data.activity.bookings)}</dd>
              <dt>Deals won in period</dt>
              <dd>{n(data.activity.won)}</dd>
              <dt className="border-t pt-2.5">Text reviews failed / waiting</dt>
              <dd className="border-t pt-2.5">
                {n(cohort.aiFailed)} / {n(cohort.aiPending)}
              </dd>
              <dt>Oldest waiting job (now)</dt>
              <dd>
                {data.queue.oldestPendingAgeSeconds === null
                  ? "None"
                  : duration(data.queue.oldestPendingAgeSeconds)}
              </dd>
              <dt>AI cost{env().AI_PROVIDER === "mock" && " (simulated provider)"}</dt>
              <dd>${cohort.costUsd.toFixed(2)}</dd>
            </dl>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Campaigns and sources</CardTitle>
          <CardDescription>
            Web leads use the last campaign link before their first submission. Native Meta forms are
            separate.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {cohort.bySource.length === 0 ? (
            <p className="py-6 text-center text-sm">
              {filter.campaignId || filter.assignee ? (
                <>
                  No leads in this period match these filters.{" "}
                  <Link
                    href={`/app/dashboard?from=${filter.from}&to=${filter.to}`}
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    Show all campaigns and people
                  </Link>
                </>
              ) : (
                "No leads in this period. Try a wider date range."
              )}
            </p>
          ) : (
            <ScrollRegion label="Campaigns and sources table">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground [&_th]:py-2 [&_th]:font-medium">
                    <th scope="col">Campaign</th>
                    <th scope="col">Source</th>
                    {["Leads", "Qualified", "Booked", "Won"].map((h) => (
                      <th scope="col" className="text-right" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cohort.bySource.map((r) => (
                    <tr key={`${r.label}|${r.source}`} className="border-b last:border-0 [&_td]:py-2">
                      <td className="pr-3 font-medium">{r.label}</td>
                      <td className="pr-3">{r.source}</td>
                      {[r.leads, r.qualified, r.booked, r.won].map((v, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: fixed metric columns
                        <td key={i} className="text-right tabular-nums">
                          {n(v)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          )}
        </CardContent>
      </Card>
    </>
  );
}
