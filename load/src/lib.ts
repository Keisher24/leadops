import { cpus, totalmem } from "node:os";
import { createDb } from "@leadops/db";
import { sql } from "drizzle-orm";

export const BASE = process.env.LOAD_BASE_URL ?? "http://localhost:3100";
export const PASSWORD = "leadops-demo-password";

/** Load scripts write and delete freely, so they only accept a local database named *_load. */
export function loadDb(max = 10) {
  const url = process.env.LOAD_DATABASE_URL ?? "";
  const parsed = URL.canParse(url) ? new URL(url) : null;
  if (!parsed || !["localhost", "127.0.0.1"].includes(parsed.hostname) || !parsed.pathname.endsWith("_load"))
    throw new Error("Set LOAD_DATABASE_URL to a disposable local database whose name ends in _load");
  if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname))
    throw new Error("Local LOAD_BASE_URL only");
  return createDb(url, { max, applicationName: "leadops-load" });
}

export function summary(ms: number[]) {
  const s = [...ms].sort((a, b) => a - b);
  const at = (q: number) =>
    Math.round((s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] ?? 0) * 10) / 10;
  return { n: s.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

export function machine() {
  return {
    cpu: cpus()[0]?.model,
    cores: cpus().length,
    memGb: Math.round(totalmem() / 2 ** 30),
    node: process.version,
  };
}

export const arg = (name: string, fallback: number) => {
  const found = process.argv.find((a) => a.startsWith(`--${name}=`));
  return found ? Number(found.split("=")[1]) : fallback;
};
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const report = (name: string, data: object) =>
  console.log(JSON.stringify({ scenario: name, at: new Date().toISOString(), ...data }, null, 1));

/**
 * Open-loop generator: requests start on schedule whether or not earlier ones finished, and
 * latency is measured from the scheduled start, so a stalled server cannot hide its delay.
 */
export async function openLoop(rate: number, total: number, send: (i: number) => Promise<void>) {
  const ms: number[] = [];
  const started = performance.now();
  const running: Promise<void>[] = [];
  for (let i = 0; i < total; i++) {
    const due = started + (i * 1000) / rate;
    const wait = due - performance.now();
    if (wait > 0) await sleep(wait);
    running.push(
      send(i).then(() => {
        ms.push(performance.now() - due);
      }),
    );
  }
  await Promise.all(running);
  const seconds = (performance.now() - started) / 1000;
  return {
    ...summary(ms),
    offeredRps: rate,
    seconds: Math.round(seconds),
    achievedRps: Math.round((total / seconds) * 10) / 10,
  };
}

export function submissionBody(run: string, i: number) {
  return {
    idempotencyKey: `load-${run}-${String(i).padStart(8, "0")}`,
    formVersion: 1,
    attribution: { firstTouch: null, lastTouch: null },
    answers: {
      full_name: `Load ${i}`,
      email: `load.${run}.${i}@load.example.test`,
      company: "Load Test Co (synthetic)",
      operating_status: "active",
      business_budget: i % 3 ? "2000_4999" : "unsure",
      buy_timeline: "15_30d",
      decision_authority: "shared",
      primary_goal: "lower_acquisition_cost",
      timezone: "America/Chicago",
      pain_details: "Our leads are poor quality. We lost 8 bookings last month.",
      contact_permissions: ["human_follow_up"],
    },
  };
}

export const postSubmission = (body: unknown) =>
  fetch(`${BASE}/api/v1/funnels/agency-guide/submissions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: new URL(BASE).origin,
      // Spread clients so valid load is not measured as rate-limited abuse.
      "X-Forwarded-For": `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.1`,
    },
    body: JSON.stringify(body),
  });

/** Stops a scenario that starts its own worker when another one would take part of its jobs. */
export async function requireNoOtherWorker(db: ReturnType<typeof loadDb>["db"]) {
  const found = await db.execute(
    sql`select 1 from pg_stat_activity where datname = current_database() and application_name = 'leadops-worker'`,
  );
  if (found.rowCount) throw new Error("Another worker is connected to this database. Stop it first.");
}
