import { describe, expect, it } from "vitest";
import { backoffDelayMs } from "./backoff";

describe("backoffDelayMs", () => {
  it("grows exponentially up to the cap (upper bound with rng ~ 1)", () => {
    const max = (n: number) =>
      backoffDelayMs(n, undefined, { baseMs: 1000, capMs: 60_000, rng: () => 0.999999 });
    expect(max(1)).toBe(999);
    expect(max(2)).toBe(1999);
    expect(max(4)).toBe(7999);
    expect(max(20)).toBe(59_999);
  });

  it("applies full jitter (lower bound 0)", () => {
    expect(backoffDelayMs(5, undefined, { rng: () => 0 })).toBe(0);
  });

  it("honours provider retry-after as a floor", () => {
    expect(backoffDelayMs(1, 5_000, { rng: () => 0 })).toBe(5_000);
  });

  it("does not overflow on very large attempt counts", () => {
    expect(Number.isFinite(backoffDelayMs(10_000, undefined, { rng: () => 0.5 }))).toBe(true);
  });
});
