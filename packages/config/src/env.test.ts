import { describe, expect, it } from "vitest";
import { ConfigError, loadWebEnv, loadWorkerEnv, redactEnv } from "./env";

const base = {
  DATABASE_URL: "postgres://leadops:secret@localhost:5432/leadops",
  BETTER_AUTH_SECRET: "x".repeat(32),
  RECEIPT_SIGNING_SECRET: "r".repeat(32),
};
const worker = { DATABASE_URL: base.DATABASE_URL, RECEIPT_SIGNING_SECRET: base.RECEIPT_SIGNING_SECRET };

describe("loadWebEnv", () => {
  it("defaults every integration to mock and live integrations off", () => {
    const env = loadWebEnv(base);
    expect(env.MAIL_PROVIDER).toBe("mock");
    expect(env.AI_PROVIDER).toBe("mock");
    expect(env.CALENDAR_PROVIDER).toBe("mock");
    expect(env.VOICE_PROVIDER).toBe("mock");
    expect(env.LIVE_INTEGRATIONS_ENABLED).toBe(false);
    expect(env.DEMO_MODE).toBe(false);
    expect(env.WORKFLOWS_ENABLED).toBe(true);
  });

  it("rejects a missing or short auth secret", () => {
    expect(() => loadWebEnv({ DATABASE_URL: base.DATABASE_URL })).toThrow(ConfigError);
    expect(() => loadWebEnv({ ...base, BETTER_AUTH_SECRET: "short" })).toThrow(/at least 32/);
  });

  it("rejects non-postgres database URLs", () => {
    expect(() => loadWebEnv({ ...base, DATABASE_URL: "mysql://localhost/db" })).toThrow(/postgres/);
  });

  it("rejects provider modes that have no implementation", () => {
    expect(() => loadWebEnv({ ...base, MAIL_PROVIDER: "sendgrid" })).toThrow(ConfigError);
    expect(() =>
      loadWebEnv({ ...base, MAIL_PROVIDER: "sendgrid", LIVE_INTEGRATIONS_ENABLED: "true" }),
    ).toThrow(ConfigError);
  });

  it("treats empty strings as unset", () => {
    const env = loadWebEnv({ ...base, DEMO_MODE: "", LOG_LEVEL: "" });
    expect(env.DEMO_MODE).toBe(false);
    expect(env.LOG_LEVEL).toBe("info");
  });

  it("parses boolean flags strictly", () => {
    expect(loadWebEnv({ ...base, DEMO_MODE: "1" }).DEMO_MODE).toBe(true);
    expect(() => loadWebEnv({ ...base, DEMO_MODE: "yes" })).toThrow(ConfigError);
  });
});

describe("loadWorkerEnv", () => {
  it("coerces and bounds numeric worker settings", () => {
    const env = loadWorkerEnv({ ...worker, WORKER_CONCURRENCY: "8" });
    expect(env.WORKER_CONCURRENCY).toBe(8);
    expect(env.WORKER_LEASE_MS).toBe(60_000);
    expect(() => loadWorkerEnv({ ...worker, WORKER_CONCURRENCY: "0" })).toThrow(ConfigError);
  });
});

describe("receipt and funnel settings", () => {
  it("requires a receipt signing secret in web and worker", () => {
    const { RECEIPT_SIGNING_SECRET: _r, ...noReceipt } = base;
    expect(() => loadWebEnv(noReceipt)).toThrow(/RECEIPT_SIGNING_SECRET/);
    expect(() => loadWorkerEnv({ DATABASE_URL: base.DATABASE_URL })).toThrow(/RECEIPT_SIGNING_SECRET/);
    expect(loadWorkerEnv(worker).APP_URL).toBe("http://localhost:3000");
  });

  it("defaults the guide resend window and submission rate limit", () => {
    const env = loadWebEnv(base);
    expect(env.GUIDE_RESEND_WINDOW_HOURS).toBe(24);
    expect(env.SUBMISSION_RATE_LIMIT_PER_MINUTE).toBe(10);
    expect(() => loadWebEnv({ ...base, GUIDE_RESEND_WINDOW_HOURS: "-1" })).toThrow(ConfigError);
  });
});

describe("redactEnv", () => {
  it("removes secrets and masks database passwords", () => {
    const redacted = redactEnv(loadWebEnv(base));
    expect(redacted.BETTER_AUTH_SECRET).toBe("[redacted]");
    expect(redacted.RECEIPT_SIGNING_SECRET).toBe("[redacted]");
    expect(String(redacted.DATABASE_URL)).not.toContain("secret");
    expect(String(redacted.DATABASE_URL)).toContain("***");
  });
});

describe("Meta settings", () => {
  const token = "meta-token-0123456789";
  it("keeps the live reader behind both the switch and a token", () => {
    expect(loadWorkerEnv(worker)).toMatchObject({ META_PROVIDER: "mock", META_GRAPH_VERSION: "v27.0" });
    const graph = { ...worker, META_PROVIDER: "graph" };
    expect(() => loadWorkerEnv({ ...graph, META_ACCESS_TOKEN: token })).toThrow(/LIVE_INTEGRATIONS_ENABLED/);
    expect(() => loadWorkerEnv({ ...graph, LIVE_INTEGRATIONS_ENABLED: "true" })).toThrow(/META_ACCESS_TOKEN/);
    const env = loadWorkerEnv({ ...graph, LIVE_INTEGRATIONS_ENABLED: "true", META_ACCESS_TOKEN: token });
    expect(JSON.stringify(redactEnv(env))).not.toContain(token);
    expect(() => loadWorkerEnv({ ...worker, META_GRAPH_VERSION: "../x" })).toThrow(ConfigError);
  });
});
