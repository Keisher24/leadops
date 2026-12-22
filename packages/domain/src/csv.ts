import { fields, intakeSchema } from "./crm";

/** Import limits. Larger files should be split; the worker commits rows in chunks. */
export const MAX_IMPORT_ROWS = 10_000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export const IMPORT_REQUIRED = ["full_name", "email", "company"] as const;
export const IMPORT_COLUMNS: readonly string[] = [...IMPORT_REQUIRED, ...fields.map((f) => f.id)];

export type CsvResult = { ok: true; header: string[]; rows: string[][] } | { ok: false; error: string };

/**
 * RFC 4180 parser: quoted fields may contain commas, doubled quotes and line breaks.
 * Rejects ambiguous input (stray or unclosed quotes) instead of guessing. Rows keep their
 * own width so callers can report the exact row that does not match the header.
 */
export function parseCsv(input: string, maxRows = MAX_IMPORT_ROWS): CsvResult {
  const text = input.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let record: string[] = [];
  let i = 0;
  const endRecord = () => {
    // A blank line is a single empty field: skip it.
    if (record.length > 1 || record[0] !== "") records.push(record);
    record = [];
  };
  while (i < text.length) {
    let value = "";
    if (text[i] === '"') {
      i++;
      for (;;) {
        const close = text.indexOf('"', i);
        if (close === -1) return { ok: false, error: `Unclosed quote near row ${records.length + 1}.` };
        value += text.slice(i, close);
        i = close + 1;
        if (text[i] !== '"') break;
        value += '"';
        i++;
      }
      if (i < text.length && !",\r\n".includes(text[i] ?? "")) {
        return { ok: false, error: `Unexpected text after a quote near row ${records.length + 1}.` };
      }
    } else {
      const start = i;
      while (i < text.length && !',\r\n"'.includes(text[i] ?? "")) i++;
      if (text[i] === '"') return { ok: false, error: `Unexpected quote near row ${records.length + 1}.` };
      value = text.slice(start, i);
    }
    record.push(value.trim());
    if (text[i] === ",") {
      i++;
      // A trailing comma at the very end of the file is one more empty field.
      if (i === text.length) record.push("");
      continue;
    }
    if (text[i] === "\r" && text[i + 1] === "\n") i++;
    i++;
    endRecord();
    if (records.length > maxRows + 1)
      return { ok: false, error: `Use ${maxRows.toLocaleString("en-US")} rows or fewer per file.` };
  }
  if (record.length) endRecord();
  const header = records.shift();
  if (!header) return { ok: false, error: "The file is empty." };
  if (!records.length) return { ok: false, error: "The file has a header but no rows." };
  return { ok: true, header, rows: records };
}

const key = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
const ALIASES: Record<string, string> = {
  name: "full_name",
  contact_name: "full_name",
  email_address: "email",
  work_email: "email",
  company_name: "company",
  organization: "company",
  budget: "business_budget",
  timeline: "buy_timeline",
  goal: "primary_goal",
};

/** Suggests a LeadOps column for each file header; null means "do not import". */
export function suggestMapping(header: string[]): Array<string | null> {
  const used = new Set<string>();
  return header.map((h) => {
    const k = key(h);
    const target = IMPORT_COLUMNS.includes(k) ? k : (ALIASES[k] ?? null);
    if (!target || used.has(target)) return null;
    used.add(target);
    return target;
  });
}

/** Returns a problem with the column mapping, or null when it can be used. */
export function mappingProblem(header: string[], mapping: Array<string | null>): string | null {
  if (mapping.length !== header.length) return "Map every column or mark it as skipped.";
  const used = mapping.filter((m) => m !== null);
  if (used.some((m) => !IMPORT_COLUMNS.includes(m))) return "A column is mapped to an unknown field.";
  if (new Set(used).size !== used.length) return "Two columns are mapped to the same field.";
  const missing = IMPORT_REQUIRED.filter((r) => !used.includes(r));
  return missing.length ? `Map these required fields: ${missing.join(", ")}.` : null;
}

const FORMULA = /^[=+@\-\t\r]/;

export type ImportRowResult = { ok: true; data: Record<string, string> } | { ok: false; error: string };

/** Validates one row through the same intake contract as manual entry. */
export function validateImportRow(mapping: Array<string | null>, values: string[]): ImportRowResult {
  if (values.length !== mapping.length)
    return { ok: false, error: `Expected ${mapping.length} columns, found ${values.length}.` };
  const data: Record<string, string> = {};
  for (const [i, column] of mapping.entries()) {
    const value = values[i];
    if (!column || !value) continue;
    if (FORMULA.test(value)) return { ok: false, error: `${column} starts with a formula character.` };
    if (Array.from(value).some((ch) => ch.charCodeAt(0) < 32))
      return { ok: false, error: `${column} contains a line break or control character.` };
    data[column] = value;
  }
  const missing = IMPORT_REQUIRED.filter((r) => !data[r]);
  if (missing.length) return { ok: false, error: `Missing ${missing.join(", ")}.` };
  const parsed = intakeSchema.safeParse(data);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path[0];
    if (typeof path === "string") return { ok: false, error: `${path} is not valid.` };
    const bad = fields.find((f) => data[f.id] && !f.options.some((o) => o.value === data[f.id]));
    return { ok: false, error: `${bad?.id ?? "Row"} has an unrecognized value.` };
  }
  return { ok: true, data: { ...data, email: parsed.data.email } };
}

/**
 * Encodes one exported cell. Values a spreadsheet would run as a formula get a leading
 * apostrophe, and every cell is quoted.
 */
export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${(FORMULA.test(text.trimStart()) || FORMULA.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
}
