"use client";

import { useState, useSyncExternalStore } from "react";
import { shortMoment, wallClock } from "@/lib/format";

/** The zone of the device staff are using. Null on the server and during hydration. */
const useDeviceZone = () =>
  useSyncExternalStore(
    () => () => {},
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => null,
  );

/**
 * The same moment on the reader's clock, or nothing when the lead's clock matches. The lead's
 * clock comes from the server, because an old browser may not know a province changed its rules.
 */
export function YourTime({ at, clock }: { at: string; clock: string }) {
  const mine = useDeviceZone();
  const date = new Date(at);
  if (!mine || wallClock(date, mine) === clock) return null;
  return <p className="text-muted-foreground">Your time: {shortMoment(date, mine)}</p>;
}

export function SlotSelect({
  slots,
  className,
}: {
  slots: Array<{ slotId: string; startUtc: string; label: string; clock: string }>;
  className: string;
}) {
  const mine = useDeviceZone();
  const [picked, setPicked] = useState("");
  const chosen = slots.find((s) => s.slotId === picked);
  const differs = mine && slots.some((s) => wallClock(new Date(s.startUtc), mine) !== s.clock);
  return (
    <div className="min-w-0">
      <label htmlFor="slot">Available times</label>
      <select
        id="slot"
        required
        name="slot"
        value={picked}
        onChange={(e) => setPicked(e.target.value)}
        className={className}
        aria-describedby="slot-zone"
      >
        <option value="" disabled>
          Choose a time
        </option>
        {slots.map((s) => (
          <option key={s.slotId} value={s.slotId}>
            {s.label}
            {differs ? ` (yours: ${shortMoment(new Date(s.startUtc), mine)})` : ""}
          </option>
        ))}
      </select>
      <p id="slot-zone" className="mt-1 text-xs text-muted-foreground">
        Times are on the lead’s clock. {differs ? "Yours is in brackets." : mine ? "It matches yours." : ""}
      </p>
      {/* Phones cut long options short, so repeat the chosen time in full. */}
      {chosen && <YourTime at={chosen.startUtc} clock={chosen.clock} />}
    </div>
  );
}
