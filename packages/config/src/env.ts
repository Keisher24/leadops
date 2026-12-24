import { z } from "zod";

/**
 * Validated runtime configuration.
 *
 * Every integration defaults to its deterministic mock. No live adapters ship yet,
 * so the provider enums only accept "mock"; adding a live value later must be paired
 * with `LIVE_INTEGRATIONS_ENABLED=true` (enforced below) and an owner decision.
 */

const bool = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

const providerMode = z.enum(["mock"]);

const baseSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .url()
    .refine((v) => v.startsWith("postgres://") || v.startsWith("postgresql://"), {
      message: "DATABASE_URL must be a postgres:// connection string",
    }),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** Global workflow kill switch: when false the worker claims no jobs. */
  WORKFLOWS_ENABLED: bool.default(true),
  /** Must be explicitly true before any non-mock provider can be configured. */
  LIVE_INTEGRATIONS_ENABLED: bool.default(false),
  MAIL_PROVIDER: providerMode.default("mock"),
  AI_PROVIDER: providerMode.default("mock"),
  CALENDAR_PROVIDER: providerMode.default("mock"),
  VOICE_PROVIDER: providerMode.default("mock"),
  /** `graph` reads real leads and also needs LIVE_INTEGRATIONS_ENABLED and META_ACCESS_TOKEN. */
  META_PROVIDER: z.enum(["mock", "graph"]).default("mock"),
});

/** Shared by web (issues receipts) and worker (puts the guide link in the email). */
const receiptSchema = z.object({
  APP_URL: z.string().url().default("http://localhost:3000"),
  RECEIPT_SIGNING_SECRET: z.string().min(32, "RECEIPT_SIGNING_SECRET must be at least 32 characters"),
});

const secret = (name: string) => z.string().min(16, `${name} must be at least 16 characters`).optional();

const webSchema = baseSchema.extend(receiptSchema.shape).extend({
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  /** Both are required before the Meta webhook endpoint answers at all. */
  META_APP_SECRET: secret("META_APP_SECRET"),
  META_VERIFY_TOKEN: secret("META_VERIFY_TOKEN"),
  /** Shows synthetic demo credentials on the sign-in page. Never enable with real users. */
  DEMO_MODE: bool.default(false),
  /** A lead who resubmits within this window is not emailed the guide again. */
  GUIDE_RESEND_WINDOW_HOURS: z.coerce
    .number()
    .int()
    .min(0)
    .max(24 * 30)
    .default(24),
  /** Per-client-address limit on public funnel submissions (per web process). */
  SUBMISSION_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(10),
});

const workerSchema = baseSchema.extend(receiptSchema.shape).extend({
  META_ACCESS_TOKEN: secret("META_ACCESS_TOKEN"),
  META_GRAPH_VERSION: z
    .string()
    .regex(/^v\d{1,3}\.\d$/)
    .default("v27.0"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(50).max(60_000).default(1000),
  WORKER_LEASE_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60_000),
  WORKER_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(8),
  WORKER_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).max(300_000).default(10_000),
});

export type BaseEnv = z.infer<typeof baseSchema>;
export type WebEnv = z.infer<typeof webSchema>;
export type WorkerEnv = z.infer<typeof workerSchema>;

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid configuration:\n  - ${issues.join("\n  - ")}`);
    this.name = "ConfigError";
  }
}

type Source = Record<string, string | undefined>;

function assertProviderGuard(env: BaseEnv): void {
  const providers = {
    MAIL_PROVIDER: env.MAIL_PROVIDER,
    AI_PROVIDER: env.AI_PROVIDER,
    CALENDAR_PROVIDER: env.CALENDAR_PROVIDER,
    VOICE_PROVIDER: env.VOICE_PROVIDER,
    META_PROVIDER: env.META_PROVIDER,
  };
  const live = Object.entries(providers).filter(([, mode]) => mode !== "mock");
  if (live.length > 0 && !env.LIVE_INTEGRATIONS_ENABLED) {
    throw new ConfigError(
      live.map(([key]) => `${key} is not "mock" but LIVE_INTEGRATIONS_ENABLED is not true`),
    );
  }
}

function parse<S extends z.ZodType>(schema: S, source: Source): z.infer<S> {
  // Treat empty strings as unset so `.env` placeholders fall back to defaults.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    throw new ConfigError(result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`));
  }
  assertProviderGuard(result.data as BaseEnv);
  return result.data;
}

export function loadBaseEnv(source: Source = process.env): BaseEnv {
  return parse(baseSchema, source);
}

export function loadWebEnv(source: Source = process.env): WebEnv {
  return parse(webSchema, source);
}

export function loadWorkerEnv(source: Source = process.env): WorkerEnv {
  const env = parse(workerSchema, source);
  if (env.META_PROVIDER === "graph" && !env.META_ACCESS_TOKEN)
    throw new ConfigError(["META_PROVIDER=graph requires META_ACCESS_TOKEN"]);
  return env;
}

const SECRET_KEYS = new Set([
  "BETTER_AUTH_SECRET",
  "RECEIPT_SIGNING_SECRET",
  "META_APP_SECRET",
  "META_VERIFY_TOKEN",
  "META_ACCESS_TOKEN",
]);

/** Safe-to-log configuration summary: secrets removed, DB credentials masked. */
export function redactEnv(env: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(env).map(([key, value]) => {
      if (SECRET_KEYS.has(key)) return [key, "[redacted]"];
      if (key === "DATABASE_URL" && typeof value === "string") {
        try {
          const url = new URL(value);
          if (url.password) url.password = "***";
          return [key, url.toString()];
        } catch {
          return [key, "[unparseable]"];
        }
      }
      return [key, value];
    }),
  );
}
