/** Bulk synthetic data: pnpm load seed --leads=100000. Clones the seeded leads' real shapes. */
import { DEMO_CAMPAIGN_SLUG, DEMO_WORKSPACE_SLUG, seedDemoData } from "@leadops/db";
import { runMigrations } from "@leadops/db/migrate";
import { sql } from "drizzle-orm";
import { arg, loadDb, PASSWORD, report } from "./lib";

const { db, close } = loadDb();
const leads = arg("leads", 10_000);
const started = performance.now();
await db.execute(sql`drop schema if exists public cascade`);
await db.execute(sql`drop schema if exists drizzle cascade`);
await db.execute(sql`create schema public`);
await runMigrations(db);
await seedDemoData(db, { password: PASSWORD, leadCount: 300, isolationLeadCount: 300 });
// Both workspaces: the measured one gets every requested lead, its neighbour a tenth more.
for (const [slug, count] of [
  [DEMO_WORKSPACE_SLUG, leads],
  ["demo-isolation", Math.round(leads / 10)],
] as const) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`insert into campaign (workspace_id, slug, name, status, form_version_id, policy_version_id)
      select c.workspace_id, c.slug || '-load-' || g, 'Load campaign ' || g, 'published', c.form_version_id, c.policy_version_id
      from campaign c join workspace w on w.id = c.workspace_id cross join generate_series(1, 3) g where w.slug = ${slug}`);
    await tx.execute(sql`create temp table t on commit drop as
      select row_number() over (order by l.id) - 1 as k, l.workspace_id, l.source, l.stage, l.assigned_user_id, l.enrichment, l.assessment, s.answers, s.form_version_id, s.attribution
      from lead l join submission s on s.lead_id = l.id join workspace w on w.id = l.workspace_id where w.slug = ${slug}`);
    await tx.execute(sql`create temp table camps on commit drop as
      select row_number() over (order by c.id) - 1 as k, c.id from campaign c join workspace w on w.id = c.workspace_id where w.slug = ${slug}`);
    await tx.execute(sql`create temp table g on commit drop as
      select i, gen_random_uuid() as lead_id, gen_random_uuid() as contact_id, now() - random() * interval '90 days' as at,
        t.*, camps.id as camp from generate_series(1, ${count}) i
      join t on t.k = i % (select count(*) from t) join camps on camps.k = i % 4`);
    await tx.execute(sql`insert into contact (id, workspace_id, full_name, email_normalized, company, time_zone, identity_conflict, created_at)
      select contact_id, workspace_id, (array['Alex','Sam','Jordan','Casey','Riley','Morgan'])[1 + i % 6] || ' Scale ' || i,
        'scale.' || i || '@scale.example.test', 'Scale Co ' || (i % 5000), 'America/New_York', i % 97 = 0, at from g`);
    await tx.execute(sql`insert into lead (id, workspace_id, contact_id, campaign_id, source, stage, assigned_user_id, enrichment, assessment, next_action_at, created_at, updated_at)
      select lead_id, workspace_id, contact_id, camp, source, stage, assigned_user_id, enrichment, assessment,
        case when i % 9 = 0 then now() + (random() * 20 - 10) * interval '1 day' end, at, at from g`);
    await tx.execute(sql`insert into submission (workspace_id, lead_id, form_version_id, source, idempotency_key, request_hash, answers, normalized, attribution, submitted_at)
      select workspace_id, lead_id, form_version_id, 'web_form', 'scale-' || lead_id, 'scale', answers, '{}', attribution, at from g`);
    await tx.execute(sql`insert into consent_event (workspace_id, contact_id, purpose, action, copy_version, origin, occurred_at)
      select workspace_id, contact_id, 'human_follow_up', 'grant', 'demo-consent-v1', 'web_form', at from g where i % 10 < 7`);
    await tx.execute(sql`insert into activity (workspace_id, lead_id, type, actor_type, details, occurred_at)
      select workspace_id, lead_id, 'lead.submitted', 'prospect'::actor_type, '{"source":"web_form"}'::jsonb, at from g
      union all select workspace_id, lead_id, 'no_answer', 'user'::actor_type, '{"from":"new","to":"attempting_contact"}'::jsonb, at + random() * interval '2 days' from g where stage <> 'new'
      union all select workspace_id, lead_id, 'answered', 'user'::actor_type, '{"to":"contacted"}'::jsonb, at + interval '3 days' from g where stage not in ('new','attempting_contact')`);
  });
}
await db.execute(sql`delete from outbox_job`);
await db.execute(sql`vacuum analyze`);
const counts =
  await db.execute(sql`select w.slug, count(*)::int as leads, count(distinct campaign_id)::int as campaigns
  from lead l join workspace w on w.id = l.workspace_id group by 1`);
const size = await db.execute(sql`select pg_size_pretty(pg_database_size(current_database())) as size`);
report("seed", {
  campaign: DEMO_CAMPAIGN_SLUG,
  workspaces: counts.rows,
  size: size.rows[0]?.size,
  seconds: Math.round((performance.now() - started) / 1000),
});
await close();
