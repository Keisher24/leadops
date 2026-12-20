import { describe, expect, it } from "vitest";
import { isJobType, JOB_TYPE_QUEUE, jobPayloadSchemas, parseJobPayload } from "./jobs";

describe("job contracts", () => {
  it("assigns every job type to a queue", () => {
    for (const type of Object.keys(jobPayloadSchemas)) {
      expect(JOB_TYPE_QUEUE[type as keyof typeof JOB_TYPE_QUEUE]).toBeDefined();
    }
  });

  it("parses valid payloads and rejects unknown types or extra fields", () => {
    expect(parseJobPayload("system.ping", { requestedBy: "test" })).toEqual({
      ok: true,
      type: "system.ping",
      payload: { requestedBy: "test" },
    });
    expect(parseJobPayload("system.nope", {})).toMatchObject({ ok: false });
    expect(parseJobPayload("system.ping", { email: "a@example.com" })).toMatchObject({ ok: false });
  });

  it("does not treat prototype keys as job types", () => {
    expect(isJobType("toString")).toBe(false);
    expect(isJobType("__proto__")).toBe(false);
  });
});
