import "server-only";
import { createRateLimiter, type RateLimiter } from "../rate-limit";
import { env } from "./env";

const globalForLimits = globalThis as unknown as { leadopsSubmissionLimiter?: RateLimiter };

/** Per-process limiter for public funnel submissions (survives dev hot reloads). */
export function submissionLimiter(): RateLimiter {
  globalForLimits.leadopsSubmissionLimiter ??= createRateLimiter({
    limit: env().SUBMISSION_RATE_LIMIT_PER_MINUTE,
    windowMs: 60_000,
  });
  return globalForLimits.leadopsSubmissionLimiter;
}
