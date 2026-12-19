/**
 * Shared adapter vocabulary. Every port method takes an explicit, scoped context and
 * returns a standardized outcome instead of throwing, so callers can choose between
 * retrying (retryable), giving up (permanent) and reconciling (unknown).
 */

export interface AdapterContext {
  /** Workspace on whose behalf the action runs; adapters must not cross it. */
  workspaceId: string;
  /** Business action name for logs/audit, e.g. "guide.deliver". */
  action: string;
  /** Stable key: replaying the same request must not repeat the side effect. */
  idempotencyKey: string;
  timeoutMs: number;
  correlationId: string;
}

export type AdapterOutcome<T> =
  | { kind: "success"; value: T }
  | { kind: "retryable"; code: string; message: string; retryAfterMs?: number }
  | { kind: "permanent"; code: string; message: string }
  /**
   * The side effect may or may not have happened (e.g. timeout after sending).
   * Do not retry blindly: reconcile with the provider or route to review.
   */
  | { kind: "unknown"; code: string; message: string };

export const success = <T>(value: T): AdapterOutcome<T> => ({ kind: "success", value });
export const retryable = (code: string, message: string, retryAfterMs?: number) =>
  ({ kind: "retryable", code, message, ...(retryAfterMs !== undefined && { retryAfterMs }) }) as const;
export const permanent = (code: string, message: string) => ({ kind: "permanent", code, message }) as const;
export const unknown = (code: string, message: string) => ({ kind: "unknown", code, message }) as const;

export function validateContext(ctx: AdapterContext): AdapterOutcome<never> | null {
  if (!ctx.workspaceId.trim()) return permanent("invalid_context", "workspaceId is required");
  if (!ctx.idempotencyKey.trim()) return permanent("invalid_context", "idempotencyKey is required");
  if (ctx.idempotencyKey.length > 200) {
    return permanent("invalid_context", "idempotencyKey exceeds 200 characters");
  }
  if (!Number.isFinite(ctx.timeoutMs) || ctx.timeoutMs <= 0) {
    return permanent("invalid_context", "timeoutMs must be positive");
  }
  return null;
}

/**
 * Runs an adapter call with the context timeout. Thrown errors and timeouts on
 * side-effecting calls become `unknown` (the effect may have happened); on read-only
 * calls they become `retryable`.
 */
export async function runWithTimeout<T>(
  ctx: AdapterContext,
  options: { sideEffect: boolean },
  fn: (signal: AbortSignal) => Promise<AdapterOutcome<T>>,
): Promise<AdapterOutcome<T>> {
  const invalid = validateContext(ctx);
  if (invalid) return invalid;
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<AdapterOutcome<T>>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      const message = `no response within ${ctx.timeoutMs}ms`;
      resolve(options.sideEffect ? unknown("timeout", message) : retryable("timeout", message));
    }, ctx.timeoutMs);
  });
  try {
    return await Promise.race([fn(controller.signal), timeout]);
  } catch (error) {
    const message = error instanceof Error ? error.message : "adapter threw a non-error value";
    return options.sideEffect ? unknown("adapter_error", message) : retryable("adapter_error", message);
  } finally {
    clearTimeout(timer);
  }
}

/** Resolves after `ms`, or rejects when the signal aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("aborted"));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new Error("aborted"));
      },
      { once: true },
    );
  });
}
