import type { AdapterContext, AdapterOutcome } from "../outcome";

export interface SlotQuery {
  fromUtc: string;
  toUtc: string;
  /** IANA timezone the prospect confirmed; used for display, slots are UTC. */
  timeZone: string;
  durationMinutes: number;
}

export interface Slot {
  slotId: string;
  startUtc: string;
  endUtc: string;
}

export interface BookingRequest {
  slotId: string;
  leadId: string;
  timeZone: string;
}

export interface Booking {
  bookingId: string;
  slotId: string;
  leadId: string;
  startUtc: string;
  endUtc: string;
  timeZone: string;
  status: "confirmed" | "cancelled";
  /** True for the local simulator; UI must label simulated bookings. */
  simulated: boolean;
}

export interface CalendarAdapter {
  readonly name: string;
  listSlots(ctx: AdapterContext, query: SlotQuery): Promise<AdapterOutcome<Slot[]>>;
  reserveOrBook(ctx: AdapterContext, request: BookingRequest): Promise<AdapterOutcome<Booking>>;
  getBooking(ctx: AdapterContext, bookingId: string): Promise<AdapterOutcome<Booking>>;
}
