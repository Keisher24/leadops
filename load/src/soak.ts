/**
 * Submissions at 10/s while the provider returns 429/500 and the database restarts.
 * LOAD_PGDATA must be the disposable cluster behind LOAD_DATABASE_URL.
 */
import { execFileSync, fork } from "node:child_process";
import { sql } from "drizzle-orm";
import { arg, loadDb, openLoop, postSubmission, report, sleep, submissionBody } from "./lib";

const { db, pool, close } = loadDb();
pool.on("error", () => {}); // idle connections drop during the restart
const data = process.env.LOAD_PGDATA ?? "";
if (!data.startsWith("/tmp/")) throw new Error("LOAD_PGDATA must be a disposable cluster under /tmp");
const seconds = arg("seconds", 120);
const run = Date.now().toString(36);
await db.execute(sql`create table if not exists load_effect (key text)`);
await db.execute(sql`truncate load_effect`);
await db.execute(sql`delete from outbox_job`);
const child = fork(new URL("./worker-child.ts", import.meta.url), {
  execArgv: ["--import", "tsx"],
  env: { ...process.env, LOAD_CONCURRENCY: "8", LOAD_FAIL_EVERY: "4", LOAD_LATENCY_MS: "50" },
});
let childExited = false;
child.on("exit", () => {
  childExited = true;
});
const accepted = new Set<string>();
const unconfirmed: number[] = [];
const codes: Record<string, number> = {};
const attempt = async (i: number) => {
  const body = submissionBody(run, i);
  let code = "network";
  try {
    const response = await postSubmission(body);
    await response.arrayBuffer();
    code = String(response.status);
  } catch {}
  codes[code] = (codes[code] ?? 0) + 1;
  if (code === "201" || code === "200") accepted.add(body.idempotencyKey);
  else unconfirmed.push(i);
};
let outageMs = 0;
const restart = sleep((seconds * 1000) / 3).then(async () => {
  const t = performance.now();
  execFileSync("pg_ctl", ["-D", data, "-m", "immediate", "stop"], { stdio: "ignore" });
  await sleep(5000);
  execFileSync(
    "pg_ctl",
    ["-D", data, "-l", `${data}/log`, "-o", "-p 55432 -k /tmp -c listen_addresses=localhost", "-w", "start"],
    {
      stdio: "ignore",
    },
  );
  outageMs = Math.round(performance.now() - t);
});
const load = await openLoop(10, seconds * 10, attempt);
await restart;
// What the browser form does: retry with the same key until there is a receipt.
const retry = unconfirmed.splice(0);
for (const i of retry) await attempt(i);
const drainStart = performance.now();
let open = 1;
while (open) {
  open =
    (
      await db.execute<{ n: number }>(
        sql`select count(*)::int as n from outbox_job where state in ('pending','running')`,
      )
    ).rows[0]?.n ?? 0;
  if (performance.now() - drainStart > 300_000) throw new Error("did not drain in 5 minutes");
  await sleep(500);
}
const like = `load-${run}-%`;
const r = (
  await db.execute<Record<string, number>>(sql`select
    (select count(*)::int from submission where idempotency_key like ${like}) as submissions,
    (select count(distinct lead_id)::int from submission where idempotency_key like ${like}) as leads,
    (select count(*)::int from delivery d join submission s on s.id = d.submission_id where s.idempotency_key like ${like}) as deliveries,
    (select count(*)::int from delivery d join submission s on s.id = d.submission_id where s.idempotency_key like ${like} and d.status = 'accepted') as accepted_guides,
    (select count(*)::int from delivery d join submission s on s.id = d.submission_id where s.idempotency_key like ${like} and d.status in ('failed','needs_review')) as visible_failures,
    (select count(*)::int from lead l join submission s on s.lead_id = l.id where s.idempotency_key like ${like} and l.enrichment->>'status' = 'ready') as text_reviewed,
    (select count(*)::int from outbox_job where state = 'dead') as dead_jobs,
    (select count(*)::int - count(distinct key)::int from load_effect) as repeated_sends`)
).rows[0];
report("soak", {
  requested: seconds * 10,
  firstTryCodes: codes,
  retriedAfterOutage: retry.length,
  outageMs,
  latency: load,
  drainSeconds: Math.round((performance.now() - drainStart) / 1000),
  workerSurvived: !childExited,
  accepted: accepted.size,
  result: r,
});
child.kill("SIGKILL");
await close();
if (accepted.size !== seconds * 10 || r?.submissions !== accepted.size || childExited) process.exitCode = 1;
process.exit();
