/**
 * Exponential backoff with full jitter: delay is uniform in [0, min(cap, base * 2^(n-1))].
 * A provider-supplied retry-after is honoured as a floor.
 */
export interface BackoffOptions {
  baseMs?: number;
  capMs?: number;
  rng?: () => number;
}

export function backoffDelayMs(attempt: number, retryAfterMs?: number, options: BackoffOptions = {}): number {
  const base = options.baseMs ?? 1_000;
  const cap = options.capMs ?? 10 * 60_000;
  const rng = options.rng ?? Math.random;
  const exponent = Math.max(0, Math.min(attempt - 1, 30));
  const ceiling = Math.min(cap, base * 2 ** exponent);
  const jittered = Math.floor(rng() * ceiling);
  return Math.max(jittered, retryAfterMs ?? 0);
}
