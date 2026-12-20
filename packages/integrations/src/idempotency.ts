import { canonicalJson } from "./hash";
import { type AdapterContext, type AdapterOutcome, permanent } from "./outcome";

/**
 * In-memory idempotency ledger used by mock adapters to model provider-side
 * idempotency: same key + same payload replays the original result; same key +
 * different payload is a permanent conflict. Keys are scoped per workspace.
 */
export class IdempotencyLedger<T> {
  private readonly entries = new Map<string, { fingerprint: string; value: T }>();

  check(ctx: AdapterContext, payload: unknown): AdapterOutcome<T> | null {
    const entry = this.entries.get(this.key(ctx));
    if (!entry) return null;
    if (entry.fingerprint !== canonicalJson(payload)) {
      return permanent("idempotency_conflict", "idempotency key was already used with a different payload");
    }
    return { kind: "success", value: entry.value };
  }

  record(ctx: AdapterContext, payload: unknown, value: T): void {
    this.entries.set(this.key(ctx), { fingerprint: canonicalJson(payload), value });
  }

  private key(ctx: AdapterContext): string {
    return `${ctx.workspaceId}\u0000${ctx.action}\u0000${ctx.idempotencyKey}`;
  }
}
