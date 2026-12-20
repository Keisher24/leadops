import { describe, expect, it } from "vitest";
import { testContext } from "../testing";
import { MockCalendarAdapter } from "./mock";
import { isValidTimeZone, timeZoneOffsetMinutes, zonedWallTimeToUtc } from "./time";

describe("timezone helpers", () => {
  it("resolves offsets across the 2026 US spring-forward transition", () => {
    expect(timeZoneOffsetMinutes(new Date("2026-03-06T15:00:00Z"), "America/New_York")).toBe(-300);
    expect(timeZoneOffsetMinutes(new Date("2026-03-09T15:00:00Z"), "America/New_York")).toBe(-240);
  });

  it("converts wall times to UTC on both sides of DST", () => {
    const before = zonedWallTimeToUtc(
      { year: 2026, month: 3, day: 6, hour: 9, minute: 0 },
      "America/New_York",
    );
    const after = zonedWallTimeToUtc(
      { year: 2026, month: 3, day: 9, hour: 9, minute: 0 },
      "America/New_York",
    );
    expect(before?.toISOString()).toBe("2026-03-06T14:00:00.000Z");
    expect(after?.toISOString()).toBe("2026-03-09T13:00:00.000Z");
  });

  it("returns null for a wall time skipped by spring-forward", () => {
    expect(
      zonedWallTimeToUtc({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, "America/New_York"),
    ).toBeNull();
  });

  it("handles zones with non-hour offsets", () => {
    const t = zonedWallTimeToUtc({ year: 2026, month: 1, day: 15, hour: 9, minute: 0 }, "Asia/Kolkata");
    expect(t?.toISOString()).toBe("2026-01-15T03:30:00.000Z");
  });

  it("validates IANA zone names", () => {
    expect(isValidTimeZone("Europe/Paris")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
  });
});

describe("MockCalendarAdapter", () => {
  const now = () => new Date("2026-03-05T12:00:00Z");
  const query = {
    fromUtc: "2026-03-05T00:00:00Z",
    toUtc: "2026-03-10T00:00:00Z",
    timeZone: "Europe/London",
    durationMinutes: 30,
  };

  it("keeps host working hours fixed in local time across DST", async () => {
    const cal = new MockCalendarAdapter({ now });
    const outcome = await cal.listSlots(testContext(), query);
    if (outcome.kind !== "success") throw new Error(outcome.kind);
    const firstOfDay = (date: string) => outcome.value.find((s) => s.startUtc.startsWith(date))?.startUtc;
    expect(firstOfDay("2026-03-06")).toBe("2026-03-06T14:00:00.000Z"); // 09:00 EST
    expect(firstOfDay("2026-03-09")).toBe("2026-03-09T13:00:00.000Z"); // 09:00 EDT
    expect(outcome.value.some((s) => s.startUtc.startsWith("2026-03-07"))).toBe(false); // Saturday
  });

  it("never offers past slots", async () => {
    const cal = new MockCalendarAdapter({ now });
    const outcome = await cal.listSlots(testContext(), query);
    if (outcome.kind !== "success") throw new Error(outcome.kind);
    expect(outcome.value.every((s) => Date.parse(s.startUtc) >= now().getTime())).toBe(true);
  });

  it("rejects forged slot ids outside working hours and past slots", async () => {
    const cal = new MockCalendarAdapter({ now });
    const book = (slotId: string) =>
      cal.reserveOrBook(testContext(), { slotId, leadId: "l", timeZone: "UTC" });
    expect(await book("mock_slot_2026-03-06T03:00:00.000Z")).toMatchObject({ code: "invalid_slot" });
    expect(await book("mock_slot_2026-03-06T14:10:00.000Z")).toMatchObject({ code: "invalid_slot" });
    expect(await book("mock_slot_2026-03-04T14:00:00.000Z")).toMatchObject({ code: "slot_unavailable" });
  });

  it("rejects ranges that are inverted, too long or a different duration", async () => {
    const cal = new MockCalendarAdapter({ now });
    expect(await cal.listSlots(testContext(), { ...query, toUtc: query.fromUtc })).toMatchObject({
      code: "invalid_range",
    });
    expect(await cal.listSlots(testContext(), { ...query, toUtc: "2026-05-01T00:00:00Z" })).toMatchObject({
      code: "invalid_range",
    });
    expect(await cal.listSlots(testContext(), { ...query, durationMinutes: 45 })).toMatchObject({
      code: "unsupported_duration",
    });
  });

  it("marks every booking as simulated", async () => {
    const cal = new MockCalendarAdapter({ now });
    const booked = await cal.reserveOrBook(testContext(), {
      slotId: "mock_slot_2026-03-06T14:00:00.000Z",
      leadId: "l",
      timeZone: "Europe/London",
    });
    expect(booked).toMatchObject({ kind: "success", value: { simulated: true, timeZone: "Europe/London" } });
  });
});
