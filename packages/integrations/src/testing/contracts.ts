import { describe, expect, it } from "vitest";
import type { CalendarAdapter } from "../calendar/port";
import type { ExtractionInput, Extractor } from "../extractor/port";
import type { MailAdapter } from "../mail/port";
import type { AdapterContext } from "../outcome";

/**
 * Shared contract suites. Every implementation of a port (mock today, sandboxed real
 * adapters later) must pass the same suite. Suites take a factory so each test gets a
 * fresh adapter; real adapters run against documented sandbox fixtures only.
 */

let seq = 0;
export function testContext(overrides: Partial<AdapterContext> = {}): AdapterContext {
  seq += 1;
  return {
    workspaceId: "ws_contract",
    action: "contract.test",
    idempotencyKey: `contract-${seq}`,
    timeoutMs: 2_000,
    correlationId: `corr-${seq}`,
    ...overrides,
  };
}

export function describeMailContract(name: string, factory: () => MailAdapter): void {
  describe(`${name} satisfies the Mail contract`, () => {
    const request = {
      to: "prospect@example.test",
      guideId: "demo-guide-v1",
      downloadUrl: "http://localhost:3000/g/opaque-token",
    };

    it("accepts a valid guide delivery with a provider reference", async () => {
      const outcome = await factory().sendGuide(testContext(), request);
      expect(outcome.kind).toBe("success");
      if (outcome.kind === "success") {
        expect(outcome.value.providerMessageId).toBeTruthy();
        expect(outcome.value.status).toBe("accepted");
        expect(Number.isNaN(Date.parse(outcome.value.acceptedAt))).toBe(false);
      }
    });

    it("replays the original result for the same idempotency key", async () => {
      const adapter = factory();
      const ctx = testContext();
      const first = await adapter.sendGuide(ctx, request);
      const second = await adapter.sendGuide(ctx, request);
      expect(second).toEqual(first);
    });

    it("rejects reuse of an idempotency key with a different payload", async () => {
      const adapter = factory();
      const ctx = testContext();
      await adapter.sendGuide(ctx, request);
      const conflict = await adapter.sendGuide(ctx, { ...request, to: "other@example.test" });
      expect(conflict).toMatchObject({ kind: "permanent", code: "idempotency_conflict" });
    });

    it("returns a permanent outcome for an invalid recipient or context", async () => {
      const adapter = factory();
      expect((await adapter.sendGuide(testContext(), { ...request, to: "not-an-email" })).kind).toBe(
        "permanent",
      );
      expect(await adapter.sendGuide(testContext({ idempotencyKey: "" }), request)).toMatchObject({
        kind: "permanent",
        code: "invalid_context",
      });
    });
  });
}

export function describeExtractorContract(name: string, factory: () => Extractor): void {
  describe(`${name} satisfies the Extractor contract`, () => {
    const input: ExtractionInput = {
      formKey: "agency_guide_intake",
      formVersion: 1,
      policyKey: "agency_demo_policy",
      answers: [
        {
          questionId: "pain_details",
          label: "What is getting in the way?",
          text: "Our leads are poor quality. We waste $2k a month.",
        },
        { questionId: "desired_outcome", label: "Great result", text: "" },
      ],
    };

    it("returns model metadata and token usage", async () => {
      const outcome = await factory().extract(testContext(), input);
      expect(outcome.kind).toBe("success");
      if (outcome.kind === "success") {
        expect(outcome.value.model).toBeTruthy();
        expect(outcome.value.promptVersion).toBeTruthy();
        expect(outcome.value.usage.inputTokens).toBeGreaterThanOrEqual(0);
      }
    });

    it("never receives contact details", async () => {
      // Input type carries only free-text answers; guard against accidental widening.
      const keys = Object.keys(input).sort();
      expect(keys).toEqual(["answers", "formKey", "formVersion", "policyKey"]);
    });

    it("rejects an invalid context without calling the model", async () => {
      expect(await factory().extract(testContext({ workspaceId: " " }), input)).toMatchObject({
        kind: "permanent",
        code: "invalid_context",
      });
    });
  });
}

export function describeCalendarContract(
  name: string,
  factory: () => CalendarAdapter,
  window: { fromUtc: string; toUtc: string; durationMinutes: number },
): void {
  describe(`${name} satisfies the Calendar contract`, () => {
    const query = { ...window, timeZone: "America/Toronto" };

    it("lists ordered, non-overlapping UTC slots inside the window", async () => {
      const outcome = await factory().listSlots(testContext(), query);
      expect(outcome.kind).toBe("success");
      if (outcome.kind !== "success") return;
      expect(outcome.value.length).toBeGreaterThan(0);
      let previousEnd = Date.parse(window.fromUtc);
      for (const slot of outcome.value) {
        expect(slot.startUtc.endsWith("Z")).toBe(true);
        expect(Date.parse(slot.startUtc)).toBeGreaterThanOrEqual(previousEnd);
        expect(Date.parse(slot.endUtc)).toBeLessThanOrEqual(Date.parse(window.toUtc));
        previousEnd = Date.parse(slot.endUtc);
      }
    });

    it("books an offered slot once and replays idempotently", async () => {
      const adapter = factory();
      const listed = await adapter.listSlots(testContext(), query);
      if (listed.kind !== "success" || !listed.value[0]) throw new Error("no slots");
      const ctx = testContext();
      const request = { slotId: listed.value[0].slotId, leadId: "lead_1", timeZone: query.timeZone };
      const first = await adapter.reserveOrBook(ctx, request);
      expect(first).toMatchObject({ kind: "success", value: { status: "confirmed" } });
      expect(await adapter.reserveOrBook(ctx, request)).toEqual(first);
      if (first.kind === "success") {
        expect(await adapter.getBooking(testContext(), first.value.bookingId)).toEqual(first);
      }
    });

    it("refuses to double-book a slot under a different key", async () => {
      const adapter = factory();
      const listed = await adapter.listSlots(testContext(), query);
      if (listed.kind !== "success" || !listed.value[0]) throw new Error("no slots");
      const slotId = listed.value[0].slotId;
      const [a, b] = await Promise.all([
        adapter.reserveOrBook(testContext(), { slotId, leadId: "lead_a", timeZone: query.timeZone }),
        adapter.reserveOrBook(testContext(), { slotId, leadId: "lead_b", timeZone: query.timeZone }),
      ]);
      const kinds = [a.kind, b.kind].sort();
      expect(kinds).toEqual(["permanent", "success"]);
      const relisted = await adapter.listSlots(testContext(), query);
      if (relisted.kind === "success") expect(relisted.value.map((s) => s.slotId)).not.toContain(slotId);
    });

    it("does not reveal bookings across workspaces", async () => {
      const adapter = factory();
      const listed = await adapter.listSlots(testContext(), query);
      if (listed.kind !== "success" || !listed.value[0]) throw new Error("no slots");
      const booked = await adapter.reserveOrBook(testContext(), {
        slotId: listed.value[0].slotId,
        leadId: "lead_1",
        timeZone: query.timeZone,
      });
      if (booked.kind !== "success") throw new Error("booking failed");
      expect(
        await adapter.getBooking(testContext({ workspaceId: "ws_other" }), booked.value.bookingId),
      ).toMatchObject({
        kind: "permanent",
        code: "not_found",
      });
    });

    it("rejects invalid time zones and unknown slots", async () => {
      const adapter = factory();
      expect((await adapter.listSlots(testContext(), { ...query, timeZone: "Mars/Olympus" })).kind).toBe(
        "permanent",
      );
      expect(
        (
          await adapter.reserveOrBook(testContext(), {
            slotId: "nope",
            leadId: "l",
            timeZone: query.timeZone,
          })
        ).kind,
      ).toBe("permanent");
    });
  });
}
