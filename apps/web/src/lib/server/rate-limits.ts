import "server-only";
import { createRateLimiter, type RateLimiter } from "../rate-limit";
import { env } from "./env";

const globalForLimits = globalThis as unknown as {
  leadopsSubmissionLimiter?: RateLimiter;
  leadopsVisitLimiter?: RateLimiter;
};

/** Per-process limiter for public funnel submissions (survives dev hot reloads). */
export function submissionLimiter(): RateLimiter {
  globalForLimits.leadopsSubmissionLimiter ??= createRateLimiter({
    limit: env().SUBMISSION_RATE_LIMIT_PER_MINUTE,
    windowMs: 60_000,
  });
  return globalForLimits.leadopsSubmissionLimiter;
}

/** Caps how fast one address can inflate the anonymous visit totals. */
export function visitLimiter(): RateLimiter {
  globalForLimits.leadopsVisitLimiter ??= createRateLimiter({ limit: 20, windowMs: 60_000 });
  return globalForLimits.leadopsVisitLimiter;
}
