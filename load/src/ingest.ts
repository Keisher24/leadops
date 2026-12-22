/** Public submissions: 10,000 at 20/s, then 50/s for 30 s, then a full reconciliation. */
import { sql } from "drizzle-orm";
import { arg, loadDb, machine, openLoop, postSubmission, report, submissionBody } from "./lib";

const { db, close } = loadDb();
const run = Date.now().toString(36);
const total = arg("total", 10_000);
const rate = arg("rate", 20);
const burst = arg("burst", 1500);
const codes: Record<string, number> = {};
const accepted = new Set<string>();
async function send(i: number) {
  const body = submissionBody(run, i);
  let code = "network";
  try {
    const response = await postSubmission(body);
    await response.arrayBuffer();
    code = String(response.status);
  } catch {}
  codes[code] = (codes[code] ?? 0) + 1;
  if (code === "201") accepted.add(body.idempotencyKey);
}
const bytes = JSON.stringify(submissionBody(run, 0)).length;
const warmup = await openLoop(10, 50, (i) => send(1_000_000 + i));
const sustained = await openLoop(rate, total, send);
const burstResult = await openLoop(50, burst, (i) => send(total + i));

const stored = await db.execute<{ k: string; leads: number; jobs: number }>(sql`
  select s.idempotency_key as k, count(distinct s.lead_id)::int as leads, count(d.id)::int as jobs
  from submission s left join delivery d on d.submission_id = s.id
  where s.idempotency_key like ${`load-${run}-%`} group by 1`);
const keys = new Set(stored.rows.map((r) => r.k));
const count = accepted.size;
report("ingest", {
  machine: machine(),
  payloadBytes: bytes,
  warmup,
  sustained,
  burst: burstResult,
  statusCodes: codes,
  reconciliation: {
    accepted: count,
    stored: keys.size,
    acceptedButMissing: [...accepted].filter((k) => !keys.has(k)).length,
    keysWithoutExactlyOneLeadAndDelivery: stored.rows.filter((r) => r.leads !== 1 || r.jobs !== 1).length,
  },
});
await close();
if (Object.keys(codes).some((c) => c !== "201") || keys.size !== count) process.exitCode = 1;
