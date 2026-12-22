"use client";
import { useState } from "react";

const label = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });

/** One column per day (or per week for long ranges), with hover and keyboard readout. */
export function DailyChart({ days }: { days: Array<{ day: string; leads: number }> }) {
  const size = days.length > 62 ? 7 : 1;
  const bars = Array.from({ length: Math.ceil(days.length / size) }, (_, i) => {
    const group = days.slice(i * size, (i + 1) * size);
    const [first, last] = [group[0]?.day ?? "", group.at(-1)?.day ?? ""];
    return {
      key: first,
      name: first === last ? label(first) : `${label(first)} – ${label(last)}`,
      leads: group.reduce((sum, d) => sum + d.leads, 0),
    };
  });
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...bars.map((b) => b.leads));
  const shown = active === null ? null : bars[active];
  return (
    <div>
      <p className="mb-2 h-5 text-sm tabular-nums" aria-live="polite">
        {shown ? (
          <>
            <span className="font-medium">{shown.leads.toLocaleString("en-US")}</span>{" "}
            <span className="text-muted-foreground">{shown.name}</span>
          </>
        ) : (
          <span className="text-muted-foreground">
            Highest {size === 1 ? "day" : "week"}:{" "}
            {max === 1 && !bars.some((b) => b.leads) ? 0 : max.toLocaleString("en-US")}
          </span>
        )}
      </p>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Leads per ${size === 1 ? "day" : "week"}`}
        aria-valuemin={1}
        aria-valuemax={bars.length}
        aria-valuenow={(active ?? bars.length - 1) + 1}
        aria-valuetext={(() => {
          const b = shown ?? bars.at(-1);
          return b ? `${b.name}: ${b.leads} leads` : "No data";
        })()}
        className="flex h-36 items-stretch border-b outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        onMouseLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
          if (!step) return;
          e.preventDefault();
          setActive((a) => Math.min(bars.length - 1, Math.max(0, (a ?? bars.length) + step)));
        }}
      >
        {bars.map((b, i) => (
          <div
            key={b.key}
            aria-hidden="true"
            className="flex min-w-0 flex-1 items-end px-px"
            onMouseEnter={() => setActive(i)}
          >
            <div
              className={`mx-auto w-full max-w-6 rounded-t-sm ${active === i ? "bg-foreground" : "bg-primary"}`}
              style={{ height: `${(b.leads / max) * 100}%`, minHeight: b.leads ? 2 : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
        <span>{label(days[0]?.day ?? "")}</span>
        <span>{label(days.at(-1)?.day ?? "")}</span>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground">View as table</summary>
        <table className="mt-2 w-full">
          <tbody>
            {bars.map((b) => (
              <tr key={b.key} className="border-b last:border-0">
                <th scope="row" className="py-1 text-left font-normal">
                  {b.name}
                </th>
                <td className="py-1 text-right tabular-nums">{b.leads.toLocaleString("en-US")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
