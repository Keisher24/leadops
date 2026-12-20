import { describe, expect, it } from "vitest";
import { clientKey, createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("allows up to the limit per window, then reports retry-after", () => {
    const rl = createRateLimiter({ limit: 2, windowMs: 60_000 });
    expect(rl.check("a", 0).allowed).toBe(true);
    expect(rl.check("a", 1).allowed).toBe(true);
    const blocked = rl.check("a", 30_000);
    expect(blocked).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 30 });
    expect(rl.check("b", 30_000).allowed).toBe(true);
    expect(rl.check("a", 60_000).allowed).toBe(true);
  });

  it("bounds memory by evicting expired and oldest keys", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1_000, maxKeys: 3 });
    for (const k of ["a", "b", "c", "d", "e"]) rl.check(k, 0);
    // "a" was evicted, so it gets a fresh window instead of being blocked.
    expect(rl.check("a", 10).allowed).toBe(true);
  });
});

describe("clientKey", () => {
  it("uses the first forwarded hop, then x-real-ip, then a shared bucket", () => {
    expect(clientKey(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientKey(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientKey(new Headers())).toBe("unknown");
    expect(clientKey(new Headers({ "x-forwarded-for": "x".repeat(500) }))).toHaveLength(64);
  });
});
