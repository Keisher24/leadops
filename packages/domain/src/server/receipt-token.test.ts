import { describe, expect, it } from "vitest";
import { createReceiptSigner } from "./receipt-token";

const signer = createReceiptSigner("s".repeat(40));
const id = "3f1c2a4e-8b7d-4c1e-9f0a-1b2c3d4e5f60";
const now = new Date("2026-12-19T12:00:00Z");
const later = new Date("2027-01-01T00:00:00Z");

describe("receipt tokens", () => {
  it("round-trips and is deterministic for idempotent replays", () => {
    const token = signer.sign(id, later);
    expect(signer.sign(id, later)).toBe(token);
    expect(signer.verify(token, now)).toEqual({ ok: true, submissionId: id, expiresAt: later });
    expect(token).not.toMatch(/@/);
  });

  it("rejects tampering, other secrets, expiry and garbage", () => {
    const token = signer.sign(id, later);
    const other = "3f1c2a4e-8b7d-4c1e-9f0a-1b2c3d4e5f61";
    expect(signer.verify(token.replace(id, other), now)).toMatchObject({
      ok: false,
      reason: "bad_signature",
    });
    expect(createReceiptSigner("t".repeat(40)).verify(token, now)).toMatchObject({ reason: "bad_signature" });
    expect(signer.verify(token, new Date("2027-02-01T00:00:00Z"))).toMatchObject({ reason: "expired" });
    for (const bad of ["", "r1.x.y.z", "r2.a.b.c", `r1.${id}.notanumber.sig`, "x".repeat(500)]) {
      expect(signer.verify(bad, now)).toMatchObject({ ok: false, reason: "malformed" });
    }
  });

  it("refuses short secrets and non-UUID ids", () => {
    expect(() => createReceiptSigner("short")).toThrow();
    expect(() => signer.sign("not-a-uuid", later)).toThrow();
  });
});
