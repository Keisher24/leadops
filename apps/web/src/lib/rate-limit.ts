/**
 * Fixed-window, in-memory rate limiter for public endpoints. Per process only: a
 * multi-instance deployment needs a shared store (documented limitation). Memory is
 * bounded by evicting expired windows and, past `maxKeys`, the oldest entries.
 */
export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  /** Seconds until the window resets (for Retry-After). */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string, now?: number): RateLimitDecision;
}

export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
  maxKeys?: number;
}): RateLimiter {
  const windows = new Map<string, { count: number; resetAt: number }>();
  const maxKeys = options.maxKeys ?? 10_000;

  function evict(now: number) {
    for (const [key, w] of windows) if (w.resetAt <= now) windows.delete(key);
    while (windows.size >= maxKeys) {
      const oldest = windows.keys().next().value;
      if (oldest === undefined) break;
      windows.delete(oldest);
    }
  }

  return {
    check(key, now = Date.now()) {
      let w = windows.get(key);
      if (!w || w.resetAt <= now) {
        if (!w && windows.size >= maxKeys) evict(now);
        w = { count: 0, resetAt: now + options.windowMs };
        windows.set(key, w);
      }
      w.count++;
      const retryAfterSeconds = Math.max(1, Math.ceil((w.resetAt - now) / 1000));
      return {
        allowed: w.count <= options.limit,
        remaining: Math.max(0, options.limit - w.count),
        retryAfterSeconds,
      };
    },
  };
}

/**
 * Best-effort client key. Behind a trusted reverse proxy the first X-Forwarded-For hop
 * is the client; without one the header is client-controlled, so this limiter is abuse
 * friction, not a security boundary.
 */
export function clientKey(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const real = headers.get("x-real-ip")?.trim();
  const candidate = forwarded || real || "unknown";
  return candidate.slice(0, 64);
}
