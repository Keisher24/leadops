"use client";
import {
  fields,
  IMPORT_COLUMNS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  mappingProblem,
  parseCsv,
  suggestMapping,
} from "@leadops/domain";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function CsvImport() {
  const router = useRouter();
  const [csv, setCsv] = useState("");
  const [mapping, setMapping] = useState<Array<string | null> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const file = mapping ? parseCsv(csv) : null;
  const preview = file?.ok ? file : null;

  function load(text: string) {
    setCsv(text);
    setMapping(null);
    setError("");
  }
  function readColumns() {
    const parsed = parseCsv(csv);
    if (!parsed.ok) return setError(parsed.error);
    setError("");
    setMapping(suggestMapping(parsed.header));
  }
  async function check() {
    if (!preview || !mapping) return;
    const problem = mappingProblem(preview.header, mapping);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/imports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv, mapping }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        import?: { id: string };
        error?: { message?: string };
      };
      if (!body.import) throw new Error(body.error?.message);
      router.push(`/app/import/${body.import.id}`);
    } catch (e) {
      setError((e instanceof Error && e.message) || "Could not check this file. Try again.");
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 [overflow-wrap:anywhere]">
      <h2>CSV import</h2>
      <p>
        Up to {MAX_IMPORT_ROWS.toLocaleString("en-US")} rows and 2 MB. You check every problem before anything
        is saved.
      </p>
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
        accept=".csv,text/csv"
        disabled={busy}
        onChange={async (e) => {
          const chosen = e.target.files?.[0];
          if (!chosen) return;
          if (chosen.size > MAX_IMPORT_BYTES) {
            load("");
            setError("Choose a CSV of 2 MB or less.");
          } else load(await chosen.text());
        }}
      />
      {!preview && (
        <>
          <Textarea
            aria-label="CSV data"
            value={csv}
            className="max-h-72 min-h-36 font-mono"
            placeholder="full_name,email,company"
            onChange={(e) => load(e.target.value)}
          />
          <Button disabled={!csv.trim()} onClick={readColumns}>
            Match columns
          </Button>
        </>
      )}
      {preview && mapping && (
        <>
          <h3 className="font-medium">Match {preview.rows.length.toLocaleString("en-US")} rows to fields</h3>
          <ul className="divide-y rounded-lg border">
            {preview.header.map((name, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: file columns are positional and may repeat
              <li key={i} className="grid gap-2 p-3 sm:grid-cols-2 sm:items-center">
                <div className="min-w-0">
                  <p className="font-medium">{name || `Column ${i + 1}`}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {preview.rows
                      .slice(0, 3)
                      .map((r) => r[i])
                      .filter(Boolean)
                      .join(" · ") || "Empty"}
                  </p>
                </div>
                <select
                  aria-label={`Field for ${name || `column ${i + 1}`}`}
                  className="w-full rounded-lg border bg-background p-2"
                  disabled={busy}
                  value={mapping[i] ?? ""}
                  onChange={(e) => setMapping(mapping.map((m, n) => (n === i ? e.target.value || null : m)))}
                >
                  <option value="">Skip this column</option>
                  {IMPORT_COLUMNS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button disabled={busy} onClick={check}>
              {busy ? "Checking…" : "Check file"}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => load("")}>
              Start over
            </Button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="font-medium text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
