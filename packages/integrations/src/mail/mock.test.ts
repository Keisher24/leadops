import { describe, expect, it } from "vitest";
import { testContext } from "../testing";
import { MockMailAdapter } from "./mock";

const request = { to: "a@example.test", guideId: "g1", downloadUrl: "http://localhost/g/t" };

describe("MockMailAdapter scenarios", () => {
  it("sends exactly once per idempotency key", async () => {
    const mail = new MockMailAdapter();
    const ctx = testContext();
    await mail.sendGuide(ctx, request);
    await mail.sendGuide(ctx, request);
    await mail.sendGuide(testContext(), request);
    expect(mail.sent).toHaveLength(2);
  });

  it("scopes idempotency keys per workspace", async () => {
    const mail = new MockMailAdapter();
    await mail.sendGuide(testContext({ idempotencyKey: "k", workspaceId: "w1" }), request);
    await mail.sendGuide(testContext({ idempotencyKey: "k", workspaceId: "w2" }), request);
    expect(mail.sent).toHaveLength(2);
  });

  it("maps provider failures to retryable vs permanent outcomes", async () => {
    const mail = new MockMailAdapter({ scenarios: ["rate_limited", "unavailable", "rejected"] });
    expect(await mail.sendGuide(testContext(), request)).toMatchObject({
      kind: "retryable",
      retryAfterMs: 5000,
    });
    expect(await mail.sendGuide(testContext(), request)).toMatchObject({
      kind: "retryable",
      code: "provider_unavailable",
    });
    expect(await mail.sendGuide(testContext(), request)).toMatchObject({
      kind: "permanent",
      code: "recipient_rejected",
    });
    expect(mail.sent).toHaveLength(0);
  });

  it("does not record a failed attempt, so a retry with the same key can succeed", async () => {
    const mail = new MockMailAdapter({ scenarios: ["unavailable"] });
    const ctx = testContext();
    expect((await mail.sendGuide(ctx, request)).kind).toBe("retryable");
    expect((await mail.sendGuide(ctx, request)).kind).toBe("success");
    expect(mail.sent).toHaveLength(1);
  });

  it("selects scenarios from reserved .test plus tags", async () => {
    const mail = new MockMailAdapter();
    const outcome = await mail.sendGuide(testContext(), {
      ...request,
      to: "casey+mock-rejected@example.test",
    });
    expect(outcome).toMatchObject({ kind: "permanent", code: "recipient_rejected" });
  });

  it("reports a timeout as unknown, not as failure, because the send may have happened", async () => {
    const mail = new MockMailAdapter({ scenarios: ["hang"] });
    const outcome = await mail.sendGuide(testContext({ timeoutMs: 20 }), request);
    expect(outcome).toMatchObject({ kind: "unknown", code: "timeout" });
  });
});
