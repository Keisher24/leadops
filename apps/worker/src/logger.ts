import pino from "pino";

/** Structured logger; known sensitive keys are redacted defensively. */
export function createLogger(level: string) {
  return pino({
    level,
    base: { service: "leadops-worker" },
    redact: {
      paths: [
        "*.email",
        "*.phone",
        "*.password",
        "*.token",
        "*.answers",
        "*.payload",
        "DATABASE_URL",
        "BETTER_AUTH_SECRET",
      ],
      censor: "[redacted]",
    },
  });
}
