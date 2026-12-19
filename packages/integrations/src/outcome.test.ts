import { describe, expect, it } from "vitest";
import { runWithTimeout, success } from "./outcome";
import { testContext } from "./testing";

describe("runWithTimeout", () => {
  it("converts thrown errors to unknown for side effects and retryable for reads", async () => {
    const boom = async () => {
      throw new Error("socket hang up");
    };
    expect(await runWithTimeout(testContext(), { sideEffect: true }, boom)).toMatchObject({
      kind: "unknown",
    });
    expect(await runWithTimeout(testContext(), { sideEffect: false }, boom)).toMatchObject({
      kind: "retryable",
    });
  });

  it("aborts the signal on timeout", async () => {
    let aborted = false;
    await runWithTimeout(testContext({ timeoutMs: 10 }), { sideEffect: true }, (signal) => {
      signal.addEventListener("abort", () => {
        aborted = true;
      });
      return new Promise(() => {});
    });
    expect(aborted).toBe(true);
  });

  it("passes through results and validates the context", async () => {
    expect(await runWithTimeout(testContext(), { sideEffect: false }, async () => success(1))).toEqual(
      success(1),
    );
    expect(
      await runWithTimeout(testContext({ timeoutMs: 0 }), { sideEffect: false }, async () => success(1)),
    ).toMatchObject({ kind: "permanent", code: "invalid_context" });
  });
});
