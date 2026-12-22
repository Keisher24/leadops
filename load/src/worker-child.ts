/** Worker process with a slow provider. Records every provider call so duplicates are visible. */
import { createReceiptSigner } from "@leadops/domain/server";
import { type MailAdapter, MockMailAdapter, retryable } from "@leadops/integrations";
import { Dispatcher } from "@leadops/worker/dispatcher";
import { createHandlers } from "@leadops/worker/handlers";
import { sql } from "drizzle-orm";
import { loadDb, sleep } from "./lib";

const concurrency = Number(process.env.LOAD_CONCURRENCY ?? 32);
const failEvery = Number(process.env.LOAD_FAIL_EVERY ?? 0);
const { db } = loadDb(concurrency + 2);
const mock = new MockMailAdapter({ latencyMs: Number(process.env.LOAD_LATENCY_MS ?? 100) });
let calls = 0;
const mail: MailAdapter = {
  name: "load-mail",
  async sendGuide(ctx, request) {
    calls++;
    if (failEvery && calls % failEvery === 0) {
      await sleep(20);
      return calls % (failEvery * 2) === 0
        ? retryable("rate_limited", "injected 429", 500)
        : retryable("provider_unavailable", "injected 500");
    }
    const outcome = await mock.sendGuide(ctx, request);
    if (outcome.kind === "success")
      await db.execute(sql`insert into load_effect values (${ctx.idempotencyKey})`);
    return outcome;
  },
};
const quiet = () => {};
new Dispatcher({
  db,
  handlers: createHandlers({
    mail,
    receiptSigner: createReceiptSigner("l".repeat(40)),
    appUrl: "http://localhost:3100",
  }),
  workerId: `load:${process.pid}`,
  queues: ["email", "imports", "ai", "system"],
  concurrency,
  leaseMs: 5_000,
  pollIntervalMs: 100,
  logger: { info: quiet, warn: quiet, error: quiet },
}).start();
setInterval(() => process.send?.({ rss: process.memoryUsage().rss }), 1000);
