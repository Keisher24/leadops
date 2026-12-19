import { stableId } from "../hash";
import { IdempotencyLedger } from "../idempotency";
import { type AdapterContext, type AdapterOutcome, permanent, runWithTimeout, success } from "../outcome";
import type { Booking, BookingRequest, CalendarAdapter, Slot, SlotQuery } from "./port";
import { isValidTimeZone, wallTimeIn, zonedWallTimeToUtc } from "./time";

export interface MockCalendarOptions {
  /** IANA zone of the (fictional) sales team's working hours. */
  hostTimeZone?: string;
  /** Working hours in host local time, [start, end). */
  workdayStartHour?: number;
  workdayEndHour?: number;
  slotMinutes?: number;
  now?: () => Date;
}

const MAX_RANGE_MS = 31 * 24 * 60 * 60 * 1000;
const SLOT_PREFIX = "mock_slot_";

/**
 * Local scheduling simulator: weekday slots in host working hours, an atomic
 * in-memory reservation per workspace, idempotent bookings and DST-aware times.
 * Every booking is marked `simulated: true`.
 */
export class MockCalendarAdapter implements CalendarAdapter {
  readonly name = "mock-calendar";
  private readonly hostTimeZone: string;
  private readonly startHour: number;
  private readonly endHour: number;
  private readonly slotMinutes: number;
  private readonly now: () => Date;
  private readonly bookings = new Map<string, Booking>(); // `${workspace}:${bookingId}`
  private readonly reservedSlots = new Map<string, string>(); // `${workspace}:${slotId}` -> bookingId
  private readonly ledger = new IdempotencyLedger<Booking>();

  constructor(options: MockCalendarOptions = {}) {
    this.hostTimeZone = options.hostTimeZone ?? "America/New_York";
    this.startHour = options.workdayStartHour ?? 9;
    this.endHour = options.workdayEndHour ?? 17;
    this.slotMinutes = options.slotMinutes ?? 30;
    this.now = options.now ?? (() => new Date());
    if (!isValidTimeZone(this.hostTimeZone)) throw new Error(`invalid host time zone ${this.hostTimeZone}`);
  }

  listSlots(ctx: AdapterContext, query: SlotQuery): Promise<AdapterOutcome<Slot[]>> {
    return runWithTimeout(ctx, { sideEffect: false }, async () => {
      if (!isValidTimeZone(query.timeZone))
        return permanent("invalid_timezone", `unknown time zone ${query.timeZone}`);
      if (query.durationMinutes !== this.slotMinutes) {
        return permanent("unsupported_duration", `only ${this.slotMinutes}-minute slots are offered`);
      }
      const from = new Date(query.fromUtc);
      const to = new Date(query.toUtc);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
        return permanent("invalid_range", "fromUtc/toUtc must be valid and ordered");
      }
      if (to.getTime() - from.getTime() > MAX_RANGE_MS)
        return permanent("invalid_range", "range exceeds 31 days");

      const earliest = Math.max(from.getTime(), this.now().getTime());
      const slots: Slot[] = [];
      for (const start of this.candidateStarts(from, to)) {
        if (start.getTime() < earliest) continue;
        const end = new Date(start.getTime() + this.slotMinutes * 60_000);
        if (end > to) continue;
        const slotId = `${SLOT_PREFIX}${start.toISOString()}`;
        if (this.reservedSlots.has(`${ctx.workspaceId}:${slotId}`)) continue;
        slots.push({ slotId, startUtc: start.toISOString(), endUtc: end.toISOString() });
      }
      return success(slots);
    });
  }

  reserveOrBook(ctx: AdapterContext, request: BookingRequest): Promise<AdapterOutcome<Booking>> {
    return runWithTimeout(ctx, { sideEffect: true }, async () => {
      const replay = this.ledger.check(ctx, request);
      if (replay) return replay;
      if (!isValidTimeZone(request.timeZone))
        return permanent("invalid_timezone", `unknown time zone ${request.timeZone}`);
      const start = this.parseSlot(request.slotId);
      if (!start) return permanent("invalid_slot", "slot id is not an offered slot");
      if (start.getTime() < this.now().getTime()) return permanent("slot_unavailable", "slot is in the past");

      // Check-and-reserve has no await in between, so it is atomic on the event loop.
      const reservationKey = `${ctx.workspaceId}:${request.slotId}`;
      if (this.reservedSlots.has(reservationKey)) {
        return permanent("slot_unavailable", "slot was just booked; offer fresh availability");
      }
      const booking: Booking = {
        bookingId: stableId("mock_booking", ctx.workspaceId, ctx.idempotencyKey),
        slotId: request.slotId,
        leadId: request.leadId,
        startUtc: start.toISOString(),
        endUtc: new Date(start.getTime() + this.slotMinutes * 60_000).toISOString(),
        timeZone: request.timeZone,
        status: "confirmed",
        simulated: true,
      };
      this.reservedSlots.set(reservationKey, booking.bookingId);
      this.bookings.set(`${ctx.workspaceId}:${booking.bookingId}`, booking);
      this.ledger.record(ctx, request, booking);
      return success(booking);
    });
  }

  getBooking(ctx: AdapterContext, bookingId: string): Promise<AdapterOutcome<Booking>> {
    return runWithTimeout(ctx, { sideEffect: false }, async () => {
      const booking = this.bookings.get(`${ctx.workspaceId}:${bookingId}`);
      return booking ? success(booking) : permanent("not_found", "booking not found in this workspace");
    });
  }

  /** Slot starts in host working hours on weekdays between from and to. */
  private *candidateStarts(from: Date, to: Date): Generator<Date> {
    // Walk host-local calendar days in 12h steps (robust to DST), padded one day
    // each side for zone offsets, visiting each local date once.
    const DAY_MS = 24 * 60 * 60 * 1000;
    const seen = new Set<string>();
    for (let t = from.getTime() - DAY_MS; t <= to.getTime() + DAY_MS; t += DAY_MS / 2) {
      const day = wallTimeIn(new Date(t), this.hostTimeZone);
      const key = `${day.year}-${day.month}-${day.day}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (day.weekday === 0 || day.weekday === 6) continue;
      for (
        let minutes = this.startHour * 60;
        minutes + this.slotMinutes <= this.endHour * 60;
        minutes += this.slotMinutes
      ) {
        const start = zonedWallTimeToUtc(
          {
            year: day.year,
            month: day.month,
            day: day.day,
            hour: Math.floor(minutes / 60),
            minute: minutes % 60,
          },
          this.hostTimeZone,
        );
        if (start && start >= from && start < to) yield start;
      }
    }
  }

  private parseSlot(slotId: string): Date | null {
    if (!slotId.startsWith(SLOT_PREFIX)) return null;
    const start = new Date(slotId.slice(SLOT_PREFIX.length));
    if (Number.isNaN(start.getTime()) || `${SLOT_PREFIX}${start.toISOString()}` !== slotId) return null;
    const wall = wallTimeIn(start, this.hostTimeZone);
    const minutes = wall.hour * 60 + wall.minute;
    const inHours = minutes >= this.startHour * 60 && minutes + this.slotMinutes <= this.endHour * 60;
    const aligned = (minutes - this.startHour * 60) % this.slotMinutes === 0;
    const weekday = wall.weekday !== 0 && wall.weekday !== 6;
    return inHours && aligned && weekday ? start : null;
  }
}
