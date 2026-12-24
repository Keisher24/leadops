/** "13m ago". Coarse on purpose: lists show this next to an exact time in the tooltip. */
export function relative(date: Date | null, now = new Date()): string {
  if (!date) return "never";
  const seconds = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)}h ago`;
  return `${Math.round(seconds / 86_400)}d ago`;
}

/** "Mon, Dec 22, 2026, 6:48 PM EST" in the given zone. */
export function moment(date: Date, timeZone: string): string {
  return date.toLocaleString("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

/** "Wed 1:00 PM EST", for a second clock beside a full date. */
export function shortMoment(date: Date, timeZone: string): string {
  return date
    .toLocaleString("en-US", {
      timeZone,
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    })
    .replace(",", "");
}

/** The date and time shown on a clock in this zone, for comparing two clocks. */
export function wallClock(date: Date, timeZone: string): string {
  return date.toLocaleString("en-US", { timeZone, hourCycle: "h23" });
}
