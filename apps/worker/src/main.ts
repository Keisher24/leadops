import { hostname } from "node:os";
import { loadWorkerEnv, redactEnv } from "@leadops/config";
import { createDb, removeHeartbeat, upsertHeartbeat } from "@leadops/db";
import { JOB_QUEUES } from "@leadops/domain";
import { createReceiptSigner } from "@leadops/domain/server";
import { MetaGraphLeadSource, MockMailAdapter } from "@leadops/integrations";
import { Dispatcher } from "./dispatcher";
import { createHandlers } from "./handlers";
import { createLogger } from "./logger";

const env = loadWorkerEnv();
const log = createLogger(env.LOG_LEVEL);
const workerId = `${hostname()}:${process.pid}`;
const queues = [...JOB_QUEUES];
const startedAt = new Date();
const handle = createDb(env.DATABASE_URL, {
  max: env.WORKER_CONCURRENCY + 2,
  applicationName: "leadops-worker",
});

log.info({ workerId, queues, config: redactEnv(env) }, "worker starting");
if (!env.WORKFLOWS_ENABLED) log.warn("WORKFLOWS_ENABLED=false: kill switch active, no jobs will be claimed");

// MAIL_PROVIDER only accepts "mock" until a live adapter ships behind
// LIVE_INTEGRATIONS_ENABLED, so no real email can leave this process.
const handlers = createHandlers({
  ...(env.META_PROVIDER === "graph" &&
    env.META_ACCESS_TOKEN && {
      leadSource: new MetaGraphLeadSource({
        accessToken: env.META_ACCESS_TOKEN,
        version: env.META_GRAPH_VERSION,
      }),
    }),
  mail: new MockMailAdapter(),
  receiptSigner: createReceiptSigner(env.RECEIPT_SIGNING_SECRET),
  appUrl: env.APP_URL,
});

const dispatcher = new Dispatcher({
  db: handle.db,
  handlers,
  workerId,
  queues,
  concurrency: env.WORKER_CONCURRENCY,
  leaseMs: env.WORKER_LEASE_MS,
  pollIntervalMs: env.WORKER_POLL_INTERVAL_MS,
  isEnabled: () => env.WORKFLOWS_ENABLED,
  logger: log,
});

const beat = () =>
  upsertHeartbeat(handle.db, { workerId, startedAt, queues }).catch((err: unknown) =>
    log.error({ err: String(err) }, "heartbeat failed"),
  );
await beat();
const heartbeat = setInterval(beat, env.WORKER_HEARTBEAT_INTERVAL_MS);
dispatcher.start();
log.info("worker ready");

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, "draining in-flight jobs");
  clearInterval(heartbeat);
  await dispatcher.stop();
  await removeHeartbeat(handle.db, workerId).catch(() => {});
  await handle.close();
  log.info("worker stopped");
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
