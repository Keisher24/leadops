"use client";
import { fields, IMPORT_REQUIRED } from "@leadops/domain";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { create } from "../actions";

const columns = [...IMPORT_REQUIRED, ...fields.map((f) => f.id)];

export function Intake({ canExport, children }: { canExport: boolean; children: React.ReactNode }) {
  const [message, say] = useState(""),
    [busy, start] = useTransition();
  function submit(data: FormData) {
    start(async () => {
      const error = await create(Object.fromEntries(columns.map((k) => [k, String(data.get(k) ?? "")])));
      say(error ?? "Saved 1 lead.");
    });
  }
  return (
    <>
      <Link className="text-sm underline" href="/app/leads">
        ← All leads
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Add or import leads</h1>
        {canExport && (
          <a
            className="text-sm font-medium underline underline-offset-4"
            href="/api/v1/exports/leads"
            download
          >
            Export leads (CSV)
          </a>
        )}
      </div>
      <p className="text-sm">
        These leads start without permission to contact. Once someone agrees, record it on their lead page. No
        guide will be sent.
      </p>
      <div className="grid items-start gap-5 text-sm md:grid-cols-2 [&_section]:min-w-0 [&_section]:rounded-xl [&_section]:border [&_section]:p-5 [&_h2]:mb-4 [&_h2]:text-lg [&_h2]:font-semibold">
        <section>
          <h2>One lead</h2>
          <form action={submit} className="grid gap-3">
            {IMPORT_REQUIRED.map((k) => (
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
            <p role="status" className="font-medium">
              {message}
            </p>
          </form>
        </section>
        {children}
      </div>
    </>
  );
}
