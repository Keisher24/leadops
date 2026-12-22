import { can, PIPELINE_STAGES, type PipelineStage } from "@leadops/domain";
import { sql } from "drizzle-orm";
import type { Database } from "../client";
import { getQueueStats, type QueueStats } from "../repositories/outbox";
import type { Staff } from "./crm";

export interface AnalyticsFilter {
  /** Inclusive calendar days in the workspace time zone, YYYY-MM-DD. */
  from: string;
  to: string;
  campaignId?: string;
  /** A user id, or "none" for unassigned leads. */
  assignee?: string;
}

/** A rate that always carries its counts. `of` is null when the denominator is not measured. */
export interface Rate {
  count: number;
  of: number | null;
}

export type BreakdownRow = {
  label: string;
  source: string;
  leads: number;
  qualified: number;
  booked: number;
  won: number;
};

export interface Analytics {
  /** Leads created in the period, followed to their current outcome. */
  cohort: {
    leads: number;
    byStage: Record<PipelineStage, number>;
    qualified: Rate;
    booked: Rate;
    attended: Rate;
    won: Rate;
    wonTotal: number;
    firstContact: { p50Seconds: number | null; p90Seconds: number | null; measured: number; missing: number };
    aiFailed: number;
    aiPending: number;
    costUsd: number;
    bySource: BreakdownRow[];
    byDay: Array<{ day: string; leads: number }>;
  };
  /** Things that happened in the period, whenever the lead was created. */
  activity: { contactAttempts: number; bookings: number; won: number };
  /** Web funnel only. Null when an assignee filter makes visits meaningless. */
  visits: { visits: number; submissions: number } | null;
  queue: QueueStats;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const MAX_RANGE_DAYS = 366;

function realDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(+date) && date.toISOString().startsWith(value);
}

export function validFilter(f: AnalyticsFilter): boolean {
  if (!realDay(f.from) || !realDay(f.to)) return false;
  const days = (Date.parse(f.to) - Date.parse(f.from)) / 86_400_000;
  if (days < 0 || days >= MAX_RANGE_DAYS) return false;
  return (!f.campaignId || UUID.test(f.campaignId)) && (f.assignee?.length ?? 0) <= 64;
}

/** Activity types whose `details.to` is a pipeline stage (others reuse that key). */
const STAGE_EVENTS = sql`('stage','booked','schedule','complete','answered','no_answer','voicemail','failed','needs_human')`;
/** A recorded attempt to reach the person, or a manual move that says one happened. */
const contactEvent = sql`(a.type in ('answered','no_answer','voicemail','failed') or (a.type = 'stage' and a.details->>'to' in ('attempting_contact','contacted')))`;

/** Workspace metrics. Rates are nested, so a numerator is always a subset of its denominator. */
export async function getAnalytics(db: Database, a: Staff, f: AnalyticsFilter): Promise<Analytics | null> {
  if (!can(a.role, "metrics.read") || !validFilter(f)) return null;
  const ws = a.workspaceId;
  const leadFilter = sql`${f.campaignId ? sql`and l.campaign_id = ${f.campaignId}` : sql``} ${
    f.assignee === "none"
      ? sql`and l.assigned_user_id is null`
      : f.assignee
        ? sql`and l.assigned_user_id = ${f.assignee}`
        : sql``
  }`;
  const bounds = sql`bounds as (
    select time_zone as tz, (${f.from}::date)::timestamp at time zone time_zone as lo,
      (${f.to}::date + 1)::timestamp at time zone time_zone as hi
    from workspace where id = ${ws})`;
  const cohort = sql`with ${bounds}, cohort as (
    select l.id, l.stage, l.source::text as source, l.campaign_id, l.created_at,
      case when c.identity_conflict then 'review' else coalesce(l.override_segment, l.assessment->>'segment', 'review') end as segment,
      l.enrichment->>'status' as ai, coalesce((l.enrichment->>'costUsd')::numeric, 0) as cost
    from lead l join contact c on c.id = l.contact_id cross join bounds b
    where l.workspace_id = ${ws} and l.created_at >= b.lo and l.created_at < b.hi ${leadFilter}
  ), ev as (
    select a.lead_id, min(a.occurred_at) filter (where ${contactEvent}) as contacted_at,
      bool_or(a.type in ${STAGE_EVENTS} and (a.details->>'to' in ('booked','attended','no_show') or a.details->>'from' in ('booked','attended','no_show'))) as booked,
      bool_or(a.type in ${STAGE_EVENTS} and (a.details->>'to' = 'attended' or a.details->>'from' = 'attended')) as attended
    from activity a join cohort on cohort.id = a.lead_id where a.workspace_id = ${ws} group by a.lead_id
  ), facts as (
    select cohort.*, segment <> 'review' as decided, segment in ('qualified_now','qualified_later') as qualified,
      stage in ('booked','attended','no_show') or coalesce(ev.booked, false) as booked,
      stage = 'attended' or coalesce(ev.attended, false) as attended,
      stage = 'won' as won, extract(epoch from ev.contacted_at - created_at) as wait
    from cohort left join ev on ev.lead_id = cohort.id
  )`;

  type Totals = Record<
    | "leads"
    | "decided"
    | "qualified"
    | "booked"
    | "attended"
    | "won_attended"
    | "won"
    | "measured"
    | "failed"
    | "pending",
    number
  > & { booked_all: number; p50: number | null; p90: number | null; cost: number };
  const [totals, stages, days, sources, period, visitRows, queue] = await Promise.all([
    db.execute<Totals>(sql`${cohort} select count(*)::int as leads,
      count(*) filter (where decided)::int as decided, count(*) filter (where qualified)::int as qualified,
      count(*) filter (where qualified and booked)::int as booked, count(*) filter (where booked)::int as booked_all,
      count(*) filter (where booked and attended)::int as attended,
      count(*) filter (where booked and attended and won)::int as won_attended, count(*) filter (where won)::int as won,
      count(wait)::int as measured, count(*) filter (where ai = 'failed')::int as failed,
      count(*) filter (where ai in ('pending','retrying'))::int as pending,
      percentile_cont(0.5) within group (order by wait)::float8 as p50,
      percentile_cont(0.9) within group (order by wait)::float8 as p90, coalesce(sum(cost), 0)::float8 as cost
      from facts`),
    db.execute<{ stage: PipelineStage; n: number }>(
      sql`${cohort} select stage, count(*)::int as n from cohort group by stage`,
    ),
    db.execute<{ day: string; n: number }>(sql`with ${bounds}
      select to_char(d, 'YYYY-MM-DD') as day, count(l.id)::int as n
      from bounds b cross join generate_series(${f.from}::date, ${f.to}::date, interval '1 day') d
      left join lead l on l.workspace_id = ${ws} ${leadFilter}
        and l.created_at >= b.lo and l.created_at < b.hi and (l.created_at at time zone b.tz)::date = d::date
      group by d order by d`),
    db.execute<BreakdownRow>(sql`${cohort} select coalesce(cp.name, 'No campaign') as label,
      case when x.source = 'web_form' then coalesce(nullif(s.src, ''), 'direct') || ' / ' || coalesce(nullif(s.medium, ''), 'none')
        else replace(x.source, '_', ' ') end as source,
      count(*)::int as leads, count(*) filter (where qualified)::int as qualified,
      count(*) filter (where booked)::int as booked, count(*) filter (where won)::int as won
      from facts x left join campaign cp on cp.id = x.campaign_id
      left join lateral (
        select attribution->'lastTouch'->>'utm_source' as src, attribution->'lastTouch'->>'utm_medium' as medium
        from submission where workspace_id = ${ws} and lead_id = x.id order by submitted_at, id limit 1) s on true
      group by 1, 2 order by leads desc, 1, 2 limit 25`),
    db.execute<{ attempts: number; bookings: number; won: number }>(sql`with ${bounds}
      select count(*) filter (where ${contactEvent})::int as attempts,
        count(*) filter (where a.type = 'booked')::int as bookings,
        count(*) filter (where a.type = 'stage' and a.details->>'to' = 'won')::int as won
      from activity a join lead l on l.id = a.lead_id cross join bounds b
      where a.workspace_id = ${ws} and a.occurred_at >= b.lo and a.occurred_at < b.hi ${leadFilter}`),
    f.assignee
      ? null
      : db.execute<{ visits: number; submissions: number }>(sql`with ${bounds} select
          (select coalesce(sum(visits), 0)::int from campaign_visit where workspace_id = ${ws}
            and day between ${f.from}::date and ${f.to}::date
            ${f.campaignId ? sql`and campaign_id = ${f.campaignId}` : sql``}) as visits,
          (select count(*)::int from submission s join lead l on l.id = s.lead_id cross join bounds b
            where s.workspace_id = ${ws} and s.source = 'web_form' and s.submitted_at >= b.lo and s.submitted_at < b.hi
            ${leadFilter}) as submissions`),
    getQueueStats(db, ws),
  ]);
  const t = totals.rows[0];
  if (!t) return null;
  const byStage = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 0])) as Record<PipelineStage, number>;
  for (const row of stages.rows) byStage[row.stage] = row.n;
  const p = period.rows[0];
  return {
    cohort: {
      leads: t.leads,
      byStage,
      qualified: { count: t.qualified, of: t.decided },
      booked: { count: t.booked, of: t.qualified },
      attended: { count: t.attended, of: t.booked_all },
      won: { count: t.won_attended, of: t.attended },
      wonTotal: t.won,
      firstContact: {
        p50Seconds: t.p50,
        p90Seconds: t.p90,
        measured: t.measured,
        missing: t.leads - t.measured,
      },
      aiFailed: t.failed,
      aiPending: t.pending,
      costUsd: t.cost,
      bySource: sources.rows,
      byDay: days.rows.map((d) => ({ day: d.day, leads: d.n })),
    },
    activity: { contactAttempts: p?.attempts ?? 0, bookings: p?.bookings ?? 0, won: p?.won ?? 0 },
    visits: visitRows?.rows[0] ?? null,
    queue,
  };
}

/** Adds one anonymous visit to today's total in the workspace time zone. */
export async function countVisit(db: Database, slug: string): Promise<boolean> {
  const result = await db.execute(sql`
    insert into campaign_visit (workspace_id, campaign_id, day, visits)
    select c.workspace_id, c.id, (now() at time zone w.time_zone)::date, 1
    from campaign c join workspace w on w.id = c.workspace_id
    where c.slug = ${slug} and c.status = 'published'
    on conflict (campaign_id, day) do update set visits = campaign_visit.visits + 1`);
  return result.rowCount === 1;
}

/** Today and the filter choices, both from the workspace itself. */
export async function analyticsOptions(db: Database, a: Staff) {
  const [today, campaigns, team] = await Promise.all([
    db.execute<{ day: string; tz: string }>(
      sql`select to_char(now() at time zone time_zone, 'YYYY-MM-DD') as day, time_zone as tz from workspace where id = ${a.workspaceId}`,
    ),
    db.execute<{ id: string; name: string }>(
      sql`select id, name from campaign where workspace_id = ${a.workspaceId} order by name, id`,
    ),
    db.execute<{ id: string; name: string }>(
      sql`select u.id, u.name from membership m join "user" u on u.id = m.user_id where m.workspace_id = ${a.workspaceId} and m.role <> 'reviewer' order by u.name`,
    ),
  ]);
  return {
    today: today.rows[0]?.day ?? new Date().toISOString().slice(0, 10),
    timeZone: today.rows[0]?.tz ?? "UTC",
    campaigns: campaigns.rows,
    team: team.rows,
  };
}
