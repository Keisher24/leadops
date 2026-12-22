"use client";
import { fields, type PipelineStage, SALES_STAGES, STAGE_LABELS, salesStage } from "@leadops/domain";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { find } from "../actions";

const views = {
  all: "All leads",
  hot: "Hot",
  review: "Needs review",

  mine: "My leads",

  due: "Follow-up due",
};
const label = (id: string, v?: string) =>
  fields.find((f) => f.id === id)?.options.find((o) => o.value === v)?.label ?? "Unknown";
export function List({
  initial,
  pipeline,
  write,
}: {
  initial: Awaited<ReturnType<typeof find>>;
  pipeline: boolean;
  write: boolean;
}) {
  const [{ rows, total, more }, set] = useState(initial),
    [page, go] = useState(0),
    [query, search] = useState(""),
    [filter, select] = useState(pipeline ? "attempting_contact" : "all");
  const [busy, start] = useTransition();
  function load(next: string, n = 0, q = query) {
    start(async () => {
      set(await find(pipeline ? "" : next, q, n, pipeline ? next : ""));
      go(n);
      select(next);
      search(q);
    });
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
        {(pipeline ? SALES_STAGES : Object.keys(views)).map((k) => (
          <Button
            key={k}
            disabled={busy}
            size="sm"
            variant={filter === k ? "secondary" : "ghost"}
            aria-pressed={filter === k}
            onClick={() => load(k)}
          >
            {pipeline ? STAGE_LABELS[k as PipelineStage] : views[k as keyof typeof views]}
          </Button>
        ))}
      </div>
      <form
        className="flex max-w-lg gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          load(filter, 0, String(new FormData(e.currentTarget).get("q")).trim());
        }}
      >
        <Input aria-label="Search leads" name="q" maxLength={120} placeholder="Name, company or email" />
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
                <th className="w-20">Score</th>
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
                      Arrived {new Date(l.createdAt).toISOString().slice(0, 16).replace("T", " ")} UTC ·{" "}
                      {Math.max(0, Math.floor((Date.now() - Number(new Date(l.createdAt))) / 86400000))} days
                      ago
                      <br />
                      {c.company} · {l.source.replaceAll("_", " ")}
                    </small>
                  </td>
                  <td>
                    {STAGE_LABELS[salesStage(l.stage)]}
                    <small>{owner ?? "Unassigned"}</small>
                  </td>
                  <td>
                    <Badge variant={segment === "qualified_now" ? "default" : "secondary"}>
                      {segment.replaceAll("_", " ")}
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
                      <small>
                        Due {new Date(l.nextActionAt).toISOString().slice(0, 16).replace("T", " ")} UTC ·{" "}
                        {nextNote}
                      </small>
                    ) : (
                      <small>No follow-up planned</small>
                    )}
                  </td>
                  <td className="font-semibold tabular-nums">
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
        <Button variant="outline" disabled={!page || busy} onClick={() => load(filter, page - 1)}>
          Previous
        </Button>
        Page {page + 1}
        <Button
          variant="outline"
          disabled={rows.length <= 20 || page >= 499 || busy}
          onClick={() => load(filter, page + 1)}
        >
          Next
        </Button>
      </div>
    </>
  );
}
