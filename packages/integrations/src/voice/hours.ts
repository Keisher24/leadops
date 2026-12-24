import { CALL_RULES } from "@leadops/domain";
import { wallTimeIn, zonedWallTimeToUtc } from "../calendar/time";

export function inCallingHours(at: Date, timeZone: string): boolean {
  const { weekday, hour } = wallTimeIn(at, timeZone);
  return weekday !== 0 && weekday !== 6 && hour >= CALL_RULES.startHour && hour < CALL_RULES.endHour;
}

/** `from` when calling is allowed then, otherwise the next weekday opening on the lead's clock. */
export function nextCallingTime(from: Date, timeZone: string): Date {
  if (inCallingHours(from, timeZone)) return from;
  const today = wallTimeIn(from, timeZone);
  for (let add = 0; add <= 7; add++) {
    // Noon UTC arithmetic on the calendar date avoids daylight-saving edges.
    const day = new Date(Date.UTC(today.year, today.month - 1, today.day + add, 12));
    const open = zonedWallTimeToUtc(
      {
        year: day.getUTCFullYear(),
        month: day.getUTCMonth() + 1,
        day: day.getUTCDate(),
        hour: CALL_RULES.startHour,
        minute: 0,
      },
      timeZone,
    );
    if (open && open > from && inCallingHours(open, timeZone)) return open;
  }
  throw new Error("no calling time within a week");
}
