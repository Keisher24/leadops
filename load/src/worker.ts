/** Drains 10,000 jobs against a 100 ms provider, with injected failures and a hard kill. */
import { type ChildProcess, fork } from "node:child_process";
import { sql } from "drizzle-orm";
import { arg, loadDb, machine, report, requireNoOtherWorker, sleep } from "./lib";

const { db, close } = loadDb();
await requireNoOtherWorker(db);
const jobs = arg("jobs", 10_000);
const concurrency = arg("concurrency", 32);
const kill = arg("kill", 1) === 1;
await db.execute(sql`create table if not exists load_effect (key text)`);
await db.execute(sql`truncate load_effect`);
await db.execute(sql`delete from outbox_job`);
// Reuse real deliveries: the oldest submissions become queued guide emails again.
const target = sql`select s.id, s.workspace_id, s.lead_id, l.contact_id from submission s join lead l on l.id = s.lead_id
  where s.idempotency_key like 'scale-%' order by s.id limit ${jobs}`;
// Two statements: within one, the insert would still see the rows being deleted.
await db.execute(sql`delete from delivery where submission_id in (select id from (${target}) t)`);
const picked = await db.execute(sql`with made as (
    insert into delivery (workspace_id, lead_id, contact_id, submission_id, artifact, status)
    select workspace_id, lead_id, contact_id, id, 'agency-growth-guide', 'queued' from (${target}) t returning id, workspace_id)
  insert into outbox_job (workspace_id, queue, type, payload, dedupe_key, correlation_id)
    select workspace_id, 'email', 'guide.deliver', jsonb_build_object('deliveryId', id), id || ':1', id::text from made`);
// Five jobs that can never succeed must be dead-lettered without blocking the rest.
await db.execute(
  sql`insert into outbox_job (queue, type, payload, correlation_id) select 'email', 'guide.deliver', '{"bad":true}', 'poison' from generate_series(1, 5)`,
);

let peakRss = 0;
const spawn = (): ChildProcess => {
  const child = fork(new URL("./worker-child.ts", import.meta.url), {
    execArgv: ["--import", "tsx"],
    env: { ...process.env, LOAD_CONCURRENCY: String(concurrency), LOAD_FAIL_EVERY: "50" },
  });
  child.on("message", (m: { rss: number }) => {
    peakRss = Math.max(peakRss, m.rss);
  });
  return child;
};
const left = async () =>
  (
    await db.execute<{ n: number }>(
      sql`select count(*)::int as n from outbox_job where state in ('pending','running')`,
    )
  ).rows[0]?.n ?? 0;
const started = performance.now();
let child = spawn();
let orphans: string[] | null = null;
let killedAt = 0;
let recoveredSeconds: number | null = null;
while ((await left()) > 0) {
  if (kill && orphans === null && (await left()) < jobs / 2) {
    child.kill("SIGKILL");
    await sleep(300);
    orphans = (
      await db.execute<{ id: string }>(sql`select id from outbox_job where state = 'running'`)
    ).rows.map((r) => r.id);
    killedAt = performance.now();
    child = spawn();
  }
  // Recovered means the exact jobs the dead process held have been finished by its successor.
  if (orphans && recoveredSeconds === null) {
    const done = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from outbox_job where state = 'succeeded' and id = any(${sql.param(orphans)}::uuid[])`,
    );
    if (done.rows[0]?.n === orphans.length)
      recoveredSeconds = Math.round((performance.now() - killedAt) / 100) / 10;
  }
  if (performance.now() - started > 900_000) throw new Error("did not drain in 15 minutes");
  await sleep(250);
}
const seconds = (performance.now() - started) / 1000;
child.kill("SIGKILL");
const r = (
  await db.execute<Record<string, number>>(sql`select
    (select count(*)::int from outbox_job where state = 'succeeded') as succeeded,
    (select count(*)::int from outbox_job where state = 'dead') as dead,
    (select count(*)::int from outbox_job where state = 'succeeded' and attempts > 1) as retried,
    (select count(*)::int from delivery d where d.id::text in (select correlation_id from outbox_job) and status = 'accepted') as accepted,
    (select count(*)::int from load_effect) as provider_calls,
    (select count(distinct key)::int from load_effect) as unique_sends`)
).rows[0];
report("worker", {
  machine: machine(),
  jobs,
  concurrency,
  providerLatencyMs: 100,
  seconds: Math.round(seconds),
  jobsPerSecond: Math.round(jobs / seconds),
  peakRssMb: Math.round(peakRss / 2 ** 20),
  jobsHeldWhenKilled: orphans?.length ?? null,
  secondsUntilThoseFinished: recoveredSeconds,
  insertedRows: picked.rowCount,
  result: r,
});
await close();
if (r?.accepted !== jobs || r.unique_sends !== jobs || r.dead !== 5) process.exitCode = 1;
process.exit();
