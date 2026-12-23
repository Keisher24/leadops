"use client";
import type { queue } from "@leadops/db";
import {
  fields,
  type PipelineStage,
  SALES_STAGES,
  SEGMENT_LABELS,
  STAGE_LABELS,
  salesStage,
  sourceLabel,
} from "@leadops/domain";
import type { Route } from "next";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { moment, relative } from "@/lib/format";
import { VIEWS } from "./views";

const label = (id: string, v?: string) =>
  fields.find((f) => f.id === id)?.options.find((o) => o.value === v)?.label ?? "Unknown";

export function List({
  rows,
  total,
  more,
  filter,
  q,
  page,
  lastPage,
  pipeline,
  write,
}: {
  rows: Awaited<ReturnType<typeof queue>>;
  total: number;
  more: boolean;
  filter: string;
  q: string;
  page: number;
  lastPage: boolean;
  pipeline: boolean;
  write: boolean;
}) {
  const router = useRouter();
  const path = usePathname();
  const [busy, start] = useTransition();
  function load(next: string, n = 1, search = q) {
    const params = new URLSearchParams({ [pipeline ? "stage" : "view"]: next });
    if (search) params.set("q", search);
    if (n > 1) params.set("page", String(n));
    start(() => router.push(`${path}?${params}` as Route));
  }
  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">{pipeline ? "Pipeline" : "Leads"}</h1>
        {write && (
          <Link
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            href="/app/import"
          >
            Add or import
          </Link>
        )}
      </div>
      <div className="flex flex-wrap gap-1 border-b pb-3">
        {(pipeline ? SALES_STAGES : Object.keys(VIEWS)).map((k) => (
          <Button
            key={k}
            disabled={busy}
            size="sm"
            variant={filter === k ? "secondary" : "ghost"}
            aria-pressed={filter === k}
            onClick={() => load(k)}
          >
            {pipeline ? STAGE_LABELS[k as PipelineStage] : VIEWS[k as keyof typeof VIEWS]}
          </Button>
        ))}
      </div>
      <form
        className="flex max-w-lg gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          load(filter, 1, String(new FormData(e.currentTarget).get("q")).trim());
        }}
      >
        <Input
          key={q}
          aria-label="Search leads"
          name="q"
          defaultValue={q}
          maxLength={120}
          placeholder="Name, company or email"
        />
        <Button type="submit" disabled={busy}>
          Search
        </Button>
      </form>
      <p className="-mb-3 text-sm text-muted-foreground tabular-nums" role="status">
        {total.toLocaleString("en-US")}
        {more ? "+" : ""} {total === 1 ? "lead" : "leads"}
      </p>
      <div aria-live="polite" aria-busy={busy} className="rounded-xl border text-sm [overflow-wrap:anywhere]">
        {!rows.length ? (
          <p className="p-8 text-center">No leads here. Try another view or clear your search.</p>
        ) : (
          <table className="block w-full text-left lg:table lg:table-fixed">
            <thead className="hidden bg-muted/50 text-xs text-muted-foreground lg:table-header-group">
              <tr>
                {[
                  "Lead / source",
                  "Stage / owner",
                  "Priority / reason",
                  "Budget / timing",
                  "Human follow-up / activity",
                ].map((h) => (
                  <th className="p-4 font-medium" key={h}>
                    {h}
                  </th>
                ))}
                <th className="w-20 p-4 text-right font-medium">Score</th>
              </tr>
            </thead>
            <tbody className="block divide-y lg:table-row-group">
              {rows.slice(0, 20).map(({ l, c, owner, segment, permission, nextNote }) => (
                <tr
                  key={l.id}
                  className="grid grid-cols-2 gap-3 p-4 hover:bg-muted/30 lg:table-row [&_td]:lg:p-4 [&_small]:block [&_small]:mt-1 [&_small]:text-muted-foreground"
                >
                  <td>
                    <Link className="font-semibold underline underline-offset-4" href={`/app/leads/${l.id}`}>
                      {c.fullName}
                    </Link>
                    <small>
                      {c.company}
                      <br />
                      <time
                        dateTime={l.createdAt.toISOString()}
                        title={moment(l.createdAt, "UTC")}
                        suppressHydrationWarning
                      >
                        {relative(l.createdAt)}
                      </time>{" "}
                      · {sourceLabel(l.source)}
                    </small>
                  </td>
                  <td>
                    {STAGE_LABELS[salesStage(l.stage)]}
                    <small>{owner ?? "Unassigned"}</small>
                  </td>
                  <td>
                    <Badge variant={segment === "qualified_now" ? "default" : "secondary"}>
                      {SEGMENT_LABELS[segment]}
                    </Badge>
                    <small>
                      {c.identityConflict
                        ? "Identity conflict"
                        : l.overrideSegment
                          ? "Manual override"
                          : l.assessment?.reason}
                    </small>
                    {l.enrichment && ["pending", "retrying", "failed"].includes(l.enrichment.status) && (
                      <small>Text review {l.enrichment.status} · rules only</small>
                    )}
                  </td>
                  <td>
                    {label("business_budget", l.assessment?.budget)}
                    <small>{label("buy_timeline", l.assessment?.timeline)}</small>
                  </td>
                  <td>
                    {c.suppressed ? "Suppressed" : permission ? "Permitted" : "No permission"}
                    {permission && l.nextActionAt ? (
                      <small suppressHydrationWarning>
                        Due {moment(l.nextActionAt, c.timeZone ?? "UTC")}
                        {nextNote && ` · ${nextNote}`}
                      </small>
                    ) : (
                      <small>No follow-up planned</small>
                    )}
                  </td>
                  <td className="font-semibold tabular-nums lg:text-right">
                    <span className="lg:hidden">Score </span>
                    {l.assessment?.score ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="flex items-center justify-end gap-3 text-sm">
        <Button variant="outline" disabled={page <= 1 || busy} onClick={() => load(filter, page - 1)}>
          Previous
        </Button>
        <span>Page {page}</span>
        <Button variant="outline" disabled={lastPage || busy} onClick={() => load(filter, page + 1)}>
          Next
        </Button>
      </div>
    </>
  );
}
