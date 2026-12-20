import { describe, expect, it } from "vitest";
import { ConfigError, loadWebEnv, loadWorkerEnv, redactEnv } from "./env";

const base = {
  DATABASE_URL: "postgres://leadops:secret@localhost:5432/leadops",
  BETTER_AUTH_SECRET: "x".repeat(32),
};

describe("loadWebEnv", () => {
  it("defaults every integration to mock and live integrations off", () => {
    const env = loadWebEnv(base);
    expect(env.MAIL_PROVIDER).toBe("mock");
    expect(env.AI_PROVIDER).toBe("mock");
    expect(env.CALENDAR_PROVIDER).toBe("mock");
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
    const env = loadWorkerEnv({ DATABASE_URL: base.DATABASE_URL, WORKER_CONCURRENCY: "8" });
    expect(env.WORKER_CONCURRENCY).toBe(8);
    expect(env.WORKER_LEASE_MS).toBe(60_000);
    expect(() => loadWorkerEnv({ DATABASE_URL: base.DATABASE_URL, WORKER_CONCURRENCY: "0" })).toThrow(
      ConfigError,
    );
  });
});

describe("redactEnv", () => {
  it("removes secrets and masks database passwords", () => {
    const redacted = redactEnv(loadWebEnv(base));
    expect(redacted.BETTER_AUTH_SECRET).toBe("[redacted]");
    expect(String(redacted.DATABASE_URL)).not.toContain("secret");
    expect(String(redacted.DATABASE_URL)).toContain("***");
  });
});
