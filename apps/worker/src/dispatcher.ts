import {
  claimJobs,
  completeJob,
  type Database,
  failJob,
  type OutboxJob,
  recoverExpiredLeases,
} from "@leadops/db";
import { type JobType, parseJobPayload } from "@leadops/domain";
import { type BackoffOptions, backoffDelayMs } from "./backoff";
import type { HandlerRegistry, HandlerResult, JobHandler } from "./handlers";

export interface Logger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

export interface DispatcherOptions {
  db: Database;
  handlers: HandlerRegistry;
  workerId: string;
  queues: string[];
  concurrency: number;
  leaseMs: number;
  pollIntervalMs: number;
  /** Kill switch: when it returns false, no jobs are claimed. */
  isEnabled?: () => boolean;
  backoff?: BackoffOptions;
  logger?: Logger;
  now?: () => Date;
}

export interface TickResult {
  claimed: number;
  succeeded: number;
  retried: number;
  dead: number;
  recovered: number;
  lostLease: number;
}

const silent: Logger = { info() {}, warn() {}, error() {} };

/**
 * Polls the outbox, claims due jobs with leases, runs handlers with bounded concurrency
 * and records outcomes. At-least-once: handlers must be idempotent.
 */
export class Dispatcher {
  private running = false;
  private loop: Promise<void> | null = null;
  private wake: (() => void) | null = null;
  private readonly log: Logger;
  private readonly now: () => Date;

  constructor(private readonly options: DispatcherOptions) {
    this.log = options.logger ?? silent;
    this.now = options.now ?? (() => new Date());
  }

  /** One poll cycle: recover expired leases, claim up to `concurrency` jobs, run them. */
  async tick(): Promise<TickResult> {
    const result: TickResult = { claimed: 0, succeeded: 0, retried: 0, dead: 0, recovered: 0, lostLease: 0 };
    result.recovered = await recoverExpiredLeases(this.options.db, this.now());
    if (result.recovered > 0)
      this.log.warn({ recovered: result.recovered }, "recovered jobs with expired leases");
    if (this.options.isEnabled && !this.options.isEnabled()) return result;

    const jobs = await claimJobs(this.options.db, {
      workerId: this.options.workerId,
      queues: this.options.queues,
      limit: this.options.concurrency,
      leaseMs: this.options.leaseMs,
      now: this.now(),
    });
    result.claimed = jobs.length;
    const outcomes = await Promise.all(jobs.map((job) => this.process(job)));
    for (const outcome of outcomes) {
      if (outcome === "succeeded") result.succeeded++;
      else if (outcome === "retry") result.retried++;
      else if (outcome === "dead") result.dead++;
      else result.lostLease++;
    }
    return result;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loop = (async () => {
      while (this.running) {
        let claimed = 0;
        try {
          claimed = (await this.tick()).claimed;
        } catch (error) {
          this.log.error({ err: errorMessage(error) }, "dispatcher tick failed");
        }
        // Keep draining while there is work; otherwise wait for the poll interval.
        if (claimed === 0 && this.running) await this.idle(this.options.pollIntervalMs);
      }
    })();
  }

  /** Stops claiming new jobs and waits for in-flight jobs to finish. */
  async stop(): Promise<void> {
    this.running = false;
    this.wake?.();
    await this.loop;
    this.loop = null;
  }

  private idle(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  private async process(job: OutboxJob): Promise<"succeeded" | "retry" | "dead" | "lost_lease"> {
    const { db, workerId } = this.options;
    const meta = { jobId: job.id, type: job.type, attempt: job.attempts, correlationId: job.correlationId };
    const parsed = parseJobPayload(job.type, job.payload);
    let result: HandlerResult;
    if (!parsed.ok) {
      result = { kind: "permanent", error: parsed.reason };
    } else {
      const handler = this.options.handlers[parsed.type] as JobHandler<JobType>;
      try {
        result = await handler(parsed.payload as never, {
          jobId: job.id,
          workspaceId: job.workspaceId,
          correlationId: job.correlationId,
          attempt: job.attempts,
          maxAttempts: job.maxAttempts,
          db,
        });
      } catch (error) {
        // Unexpected exceptions are treated as transient; bounded by max attempts.
        result = {
          kind: "retryable",
          error:
            job.type === "lead.enrich"
              ? "enrichment_unavailable"
              : job.type === "booking.confirm"
                ? "confirmation_unavailable"
                : ["meta.ingest", "import.process", "voice.call"].includes(job.type)
                  ? // Database errors can quote row values, so keep contact details out of the queue.
                    "handler_error"
                  : `handler threw: ${errorMessage(error)}`,
        };
      }
    }

    if (result.kind === "success") {
      const ok = await completeJob(db, job.id, workerId, this.now());
      if (!ok) this.log.warn(meta, "lease lost before completion; another worker owns the job");
      return ok ? "succeeded" : "lost_lease";
    }
    const retryAt =
      result.kind === "retryable"
        ? new Date(
            this.now().getTime() + backoffDelayMs(job.attempts, result.retryAfterMs, this.options.backoff),
          )
        : null;
    const error = result.kind === "unknown" ? `needs_review: ${result.error}` : result.error;
    const outcome = await failJob(db, { jobId: job.id, workerId, error, retryAt, now: this.now() });
    const level = outcome === "dead" ? "error" : "warn";
    this.log[level]({ ...meta, outcome, resultKind: result.kind, error }, "job did not succeed");
    return outcome;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
