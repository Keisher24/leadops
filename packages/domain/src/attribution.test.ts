import { describe, expect, it } from "vitest";
import { attributionSchema, EMPTY_ATTRIBUTION, mergeTouch, touchFromUrl } from "./attribution";

const at = new Date("2026-12-19T12:00:00Z");

describe("touchFromUrl", () => {
  it("captures only UTM parameters and the landing path", () => {
    const touch = touchFromUrl(
      new URL(
        "http://x.test/f/agency-guide?utm_source=demo&utm_medium=paid_social&fbclid=abc&email=a@b.test",
      ),
      at,
    );
    expect(touch).toEqual({
      utm_source: "demo",
      utm_medium: "paid_social",
      landing_path: "/f/agency-guide",
      captured_at: at.toISOString(),
    });
  });

  it("truncates long values and strips control characters", () => {
    const touch = touchFromUrl(new URL(`http://x.test/f/a?utm_campaign=${"x".repeat(500)}%00`), at);
    expect(touch.utm_campaign).toHaveLength(200);
  });
});

describe("mergeTouch", () => {
  const campaign = touchFromUrl(new URL("http://x.test/f/a?utm_source=demo"), at);
  const direct = touchFromUrl(new URL("http://x.test/f/a"), new Date(at.getTime() + 1000));

  it("keeps first touch and only replaces last touch with campaign visits", () => {
    const first = mergeTouch(EMPTY_ATTRIBUTION, campaign);
    expect(first).toEqual({ firstTouch: campaign, lastTouch: campaign });
    const afterDirect = mergeTouch(first, direct);
    expect(afterDirect.lastTouch).toBe(campaign);
    const second = touchFromUrl(new URL("http://x.test/f/a?utm_source=newsletter"), at);
    expect(mergeTouch(afterDirect, second)).toEqual({ firstTouch: campaign, lastTouch: second });
  });
});

describe("attributionSchema", () => {
  it("rejects unexpected keys and absolute landing URLs", () => {
    const touch = { landing_path: "/f/a", captured_at: at.toISOString() };
    expect(attributionSchema.safeParse({ firstTouch: touch, lastTouch: null }).success).toBe(true);
    expect(
      attributionSchema.safeParse({ firstTouch: { ...touch, gclid: "x" }, lastTouch: null }).success,
    ).toBe(false);
    expect(
      attributionSchema.safeParse({
        firstTouch: { ...touch, landing_path: "https://evil.example" },
        lastTouch: null,
      }).success,
    ).toBe(false);
  });
});
