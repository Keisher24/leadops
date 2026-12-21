"use client";
import { fields } from "@leadops/domain";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { create } from "../actions";

const required = ["full_name", "email", "company"];
const columns = [...required, ...fields.map((f) => f.id)];
function parse(text: string) {
  const lines = text.trim().split(/\r?\n/);
  const header =
    lines
      .shift()
      ?.split(",")
      .map((k) => k.trim()) ?? [];
  if (
    !required.every((k) => header.includes(k)) ||
    header.some((k) => !columns.includes(k)) ||
    new Set(header).size !== header.length ||
    lines.length > 100 ||
    !lines.length
  )
    return [];
  return lines.map((line) => {
    const values = line.match(/(?:^|,)(?:"(?:[^"]|"")*"|[^",]*)(?=,|$)/g);
    if (!values || values.join("") !== line || values.length !== header.length) return {};
    return Object.fromEntries(
      header.map((k, i) => [
        k,
        values[i]?.replace(/^,/, "").replace(/^"|"$/g, "").replaceAll('""', '"').trim(),
      ]),
    );
  });
}
export function Intake() {
  const [message, say] = useState(""),
    [rows, preview] = useState<ReturnType<typeof parse>>([]),
    [busy, start] = useTransition(),
    [csv, set] = useState("");
  function submit(data?: FormData) {
    const batch = data
      ? [Object.fromEntries(columns.map((k) => [k, String(data.get(k) ?? "")]))]
      : rows.length
        ? rows
        : parse(csv);
    if (!batch.length) {
      say("Check the header and include 1–100 data rows.");
      return;
    }
    const dry = !data && !rows.length;
    start(async () => {
      const error = await create(batch, !data, dry);
      say(error ?? (dry ? "Check the preview before importing." : `Saved ${batch.length} lead(s).`));
      preview(!error && dry ? batch : []);
      if (!error && !dry) set("");
    });
  }
  return (
    <>
      <Link className="text-sm underline" href="/app/leads">
        ← All leads
      </Link>
      <h1 className="text-2xl font-semibold">Add or import leads</h1>
      <p className="text-sm">These leads have no follow-up permission. No guide will be sent.</p>
      <p role="status" className="font-medium">
        {message}
      </p>
      <div className="grid gap-5 text-sm md:grid-cols-2 [&_section]:min-w-0 [&_section]:rounded-xl [&_section]:border [&_section]:p-5 [&_h2]:mb-4 [&_h2]:text-lg [&_h2]:font-semibold">
        <section>
          <h2>One lead</h2>
          <form action={submit} className="grid gap-3">
            {required.map((k) => (
              <label htmlFor={k} className="capitalize" key={k}>
                {k.replace("_", " ")}
                <Input id={k} type={k === "email" ? "email" : "text"} name={k} required />
              </label>
            ))}
            {fields.map((f) => (
              <label key={f.id}>
                {f.label}
                <select className="block w-full rounded-lg border bg-background p-2" name={f.id}>
                  <option value="">Unknown</option>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <Button type="submit" disabled={busy}>
              Add lead
            </Button>
          </form>
        </section>
        <section className="space-y-4 [overflow-wrap:anywhere]">
          <h2>CSV import</h2>
          <p>Use one line per lead, up to 100 rows. Include full_name, email and company in any order.</p>
          <details>
            <summary>Optional columns and accepted values</summary>
            {fields.map((f) => (
              <p className="my-2" key={f.id}>
                <strong>{f.id}</strong> · {f.options.map((o) => o.value).join(", ")}
              </p>
            ))}
          </details>
          <Input
            aria-label="CSV file"
            type="file"
            accept=".csv"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              preview([]);
              set("");
              if (file && file.size <= 100000) set(await file.text());
              else say("Choose a CSV under 100 KB.");
            }}
          />
          <Textarea
            aria-label="CSV data"
            value={csv}
            disabled={busy}
            className="min-h-36 font-mono"
            placeholder="full_name,email,company"
            onChange={(e) => {
              set(e.target.value);
              preview([]);
            }}
          />
          {rows.map((row) => (
            <p key={row.email}>
              {row.full_name} · {row.company} · {row.email}
            </p>
          ))}
          <Button disabled={busy} onClick={() => submit()}>
            {rows.length ? `Import ${rows.length} leads` : "Preview CSV"}
          </Button>
        </section>
      </div>
    </>
  );
}
