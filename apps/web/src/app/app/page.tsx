import { getQueueStats, getWorkerStatus, getWorkspaceOverview, listRecentSubmissions } from "@leadops/db";
import {
  can,
  PIPELINE_STAGES,
  permissionsFor,
  ROLE_LABELS,
  SALES_STAGES,
  STAGE_LABELS,
  salesStage,
} from "@leadops/domain";
import type { Metadata } from "next";
import Link from "next/link";
import { ScrollRegion } from "@/components/scroll-region";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { resolveActor } from "@/lib/server/actor";
import { getDb } from "@/lib/server/db";
import { env } from "@/lib/server/env";
import { PipelineCheckButton } from "./pipeline-check-button";
import { RecentSubmissions } from "./recent-submissions";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

const number = new Intl.NumberFormat("en-US");

function relative(date: Date | null, now: Date): string {
  if (!date) return "never";
  const seconds = Math.round((now.getTime() - date.getTime()) / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)}h ago`;
  return `${Math.round(seconds / 86_400)}d ago`;
}

export default async function OverviewPage() {
  const { actor } = await resolveActor();
  if (!actor) return null; // layout already handled unauthenticated / no-workspace states
  const db = getDb();
  const now = new Date();
  const config = env();
  const [overview, queue, worker, recent] = await Promise.all([
    getWorkspaceOverview(db, actor.workspaceId, now),
    getQueueStats(db, actor.workspaceId, now),
    getWorkerStatus(db, 30_000, now),
    listRecentSubmissions(db, actor.workspaceId, 8),
  ]);
  if (!overview) return null;

  const stageRows = SALES_STAGES.map((stage) => ({
    stage,
    count: PIPELINE_STAGES.filter((raw) => salesStage(raw) === stage).reduce(
      (total, raw) => total + (overview.leadsByStage[raw] ?? 0),
      0,
    ),
  }));
  const maxStage = Math.max(1, ...stageRows.map((r) => r.count));
  const stats = [
    { label: "Total leads", value: overview.totalLeads, hint: "All stages" },
    { label: "New and unassigned", value: overview.unassignedNewLeads, hint: "Waiting for a setter" },
    { label: "Submitted in 7 days", value: overview.leadsLast7Days, hint: "By submission time" },
    { label: "Booked", value: overview.leadsByStage.booked ?? 0, hint: "Stage = booked" },
  ];

  return (
    <>
      <div className="flex flex-col gap-1">
        <Link
          href="/app/dashboard"
          className="order-last w-fit rounded-md py-1 text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          View conversion dashboard
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-muted-foreground">
          {overview.workspace.name}
          {overview.workspace.isDemo && " · synthetic demo data"} · last activity{" "}
          {relative(overview.lastActivityAt, now)}
        </p>
      </div>

      <section aria-label="Key counts" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} size="sm">
            <CardHeader>
              <CardTitle className="font-normal text-muted-foreground">{s.label}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1">
              <p className="text-2xl font-semibold tracking-tight tabular-nums">{number.format(s.value)}</p>
              <p className="text-xs text-muted-foreground">{s.hint}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Pipeline by stage</CardTitle>
            <CardDescription>
              Current stage of every lead. Qualification is tracked separately.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {overview.totalLeads === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>No leads yet</EmptyTitle>
                  <EmptyDescription>
                    Leads appear here as soon as a campaign submission is accepted.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <table className="w-full text-sm">
                <caption className="sr-only">Lead count per pipeline stage</caption>
                <thead className="sr-only">
                  <tr>
                    <th scope="col">Stage</th>
                    <th scope="col">Leads</th>
                    <th scope="col">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {stageRows.map(({ stage, count }) => (
                    <tr key={stage} className="border-b last:border-0">
                      <th scope="row" className="w-44 py-1.5 pr-3 text-left font-normal">
                        {STAGE_LABELS[stage]}
                      </th>
                      <td className="w-12 py-1.5 pr-3 text-right font-medium tabular-nums">{count}</td>
                      <td className="py-1.5" aria-hidden="true">
                        <div className="h-1.5 rounded-full bg-muted">
                          <div
                            className="h-1.5 rounded-full bg-primary"
                            style={{ width: `${(count / maxStage) * 100}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>System status</CardTitle>
              <CardDescription>Background worker, job queue and integration modes.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Worker</dt>
                <dd className="flex items-center gap-2">
                  {worker.activeWorkers > 0 ? (
                    <Badge variant="success">Running ({worker.activeWorkers})</Badge>
                  ) : (
                    <Badge variant="warning">Not running</Badge>
                  )}
                  <span className="text-xs text-muted-foreground">
                    heartbeat {relative(worker.lastSeenAt, now)}
                  </span>
                </dd>
                <dt className="text-muted-foreground">Jobs</dt>
                <dd className="tabular-nums">
                  {queue.pending} pending · {queue.running} running · {queue.succeeded} done ·{" "}
                  <span className={queue.dead > 0 ? "font-medium text-destructive" : undefined}>
                    {queue.dead} failed
                  </span>
                  {queue.oldestPendingAgeSeconds !== null && (
                    <span className="block text-xs text-muted-foreground">
                      oldest pending {queue.oldestPendingAgeSeconds}s
                    </span>
                  )}
                </dd>
                <dt className="text-muted-foreground">Workflows</dt>
                <dd>
                  {config.WORKFLOWS_ENABLED ? (
                    <Badge variant="success">Enabled</Badge>
                  ) : (
                    <Badge variant="destructive">Paused by kill switch</Badge>
                  )}
                </dd>
                <dt className="text-muted-foreground">Integrations</dt>
                <dd className="flex flex-wrap gap-1.5">
                  <Badge variant="outline">Email: {config.MAIL_PROVIDER}</Badge>
                  <Badge variant="outline">AI: {config.AI_PROVIDER}</Badge>
                  <Badge variant="outline">Calendar: {config.CALENDAR_PROVIDER}</Badge>
                  <Badge variant="outline">Meta: {config.META_PROVIDER}</Badge>
                </dd>
                <dt className="text-muted-foreground">Live providers</dt>
                <dd>{config.LIVE_INTEGRATIONS_ENABLED ? "Enabled" : "Disabled (mock adapters only)"}</dd>
              </dl>
              {worker.activeWorkers === 0 && (
                <p className="text-xs text-muted-foreground">
                  Start it with <code className="font-mono text-foreground">pnpm dev:worker</code>. Accepted
                  work waits safely in the queue until a worker is running.
                </p>
              )}
              {can(actor.role, "outbox.replay") && <PipelineCheckButton />}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Your access</CardTitle>
              <CardDescription>
                {actor.name} · {ROLE_LABELS[actor.role]}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="mb-2 text-sm">
                {actor.role === "reviewer"
                  ? "You can view workspace data but cannot change it or trigger external actions."
                  : actor.role === "setter"
                    ? "You can work leads. Policy, team and integration settings are owner-only."
                    : "You control this workspace's campaigns, policy, team and integrations."}
              </p>
              <ul className="flex flex-wrap gap-1.5" aria-label="Granted permissions">
                {permissionsFor(actor.role).map((p) => (
                  <li key={p}>
                    <Badge variant="secondary" className="font-mono">
                      {p}
                    </Badge>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>

      <RecentSubmissions
        rows={recent}
        canRetry={can(actor.role, "leads.write")}
        relative={(d) => relative(d, now)}
        campaignPath={overview.campaigns[0] ? `/f/${overview.campaigns[0].slug}` : null}
      />

      <Card>
        <CardHeader>
          <CardTitle>Campaigns</CardTitle>
          <CardDescription>
            Each campaign pins an immutable form version and qualification policy version.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.campaigns.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No campaigns</EmptyTitle>
                <EmptyDescription>Run the seed script to create the demo campaign.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ScrollRegion label="Campaigns table">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Campaign
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Status
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Form
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Policy
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      Leads
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {overview.campaigns.map((c) => (
                    <tr key={c.id} className="border-b last:border-0">
                      <td className="py-2 pr-3">
                        <div className="font-medium">{c.name}</div>
                        {c.status === "published" ? (
                          <a
                            href={`/f/${c.slug}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono text-xs text-primary underline-offset-4 hover:underline"
                          >
                            /f/{c.slug}
                            <span className="sr-only"> (opens public page in a new tab)</span>
                          </a>
                        ) : (
                          <div className="font-mono text-xs text-muted-foreground">/f/{c.slug}</div>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        <Badge variant={c.status === "published" ? "success" : "secondary"}>{c.status}</Badge>
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs">
                        {c.formKey} v{c.formVersion}
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs">
                        {c.policyKey} v{c.policyVersion}
                      </td>
                      <td className="py-2 text-right tabular-nums">{number.format(c.leadCount)}</td>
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
