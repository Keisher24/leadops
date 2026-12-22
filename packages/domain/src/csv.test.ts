import { describe, expect, it } from "vitest";
import { csvCell, mappingProblem, parseCsv, suggestMapping, validateImportRow } from "./csv";

describe("parseCsv", () => {
  it("handles quotes, commas, line breaks, CRLF, BOM and blank lines", () => {
    expect(parseCsv('\uFEFFname,note\r\n"Lee, A","said ""hi""\nthen left"\r\n\r\nKim,\r\n')).toEqual({
      ok: true,
      header: ["name", "note"],
      rows: [
        ["Lee, A", 'said "hi"\nthen left'],
        ["Kim", ""],
      ],
    });
    expect(parseCsv("a,b\n1,")).toMatchObject({ rows: [["1", ""]] });
  });
  it("rejects ambiguous quoting, empty files and too many rows", () => {
    for (const bad of ['a\n"open', 'a\n"x"y', 'a\nx"y', "", "a,b\n"]) expect(parseCsv(bad).ok).toBe(false);
    expect(parseCsv("a\n1\n2\n3", 2).ok).toBe(false);
    expect(parseCsv("a\n1\n2", 2).ok).toBe(true);
  });
});

describe("column mapping and rows", () => {
  const header = ["Full Name", "Work Email", "Company", "Budget", "Notes"];
  const mapping = suggestMapping(header);
  it("suggests fields without mapping two columns to one", () => {
    expect(mapping).toEqual(["full_name", "email", "company", "business_budget", null]);
    expect(suggestMapping(["email", "Email address"])).toEqual(["email", null]);
    expect(mappingProblem(header, mapping)).toBeNull();
    expect(mappingProblem(["a"], ["email"])).toMatch(/full_name/);
    expect(mappingProblem(["a", "b"], ["email", "email"])).toMatch(/same field/);
    expect(mappingProblem(["a"], ["constructor"])).toMatch(/unknown/);
  });
  it("validates rows without echoing submitted values", () => {
    expect(validateImportRow(mapping, ["Lee", "LEE@Example.test", "Co", "5000_plus", "=x"])).toMatchObject({
      ok: true,
      data: { email: "lee@example.test", business_budget: "5000_plus" },
    });
    const error = (row: string[]) => {
      const r = validateImportRow(mapping, row);
      return r.ok ? null : r.error;
    };
    expect(error(["Lee", "secret-not-email", "Co", "", ""])).toBe("email is not valid.");
    expect(error(["Lee", "l@example.test", "Co", "lots", ""])).toBe(
      "business_budget has an unrecognized value.",
    );
    expect(error(["=HYPERLINK(1)", "l@example.test", "Co", "", ""])).toMatch(/formula/);
    expect(error(["", "l@example.test", "", "", ""])).toBe("Missing full_name, company.");
    expect(error(["Lee"])).toMatch(/Expected 5/);
  });
});

it("neutralizes formulas in exported cells", () => {
  expect(csvCell('=1+"a"')).toBe('"\'=1+""a"""');
  for (const v of ["+1", "-1", "@x", "  =x", "\tx"]) expect(csvCell(v)).toContain("\"'");
  expect(csvCell("Lee, Inc")).toBe('"Lee, Inc"');
  expect(csvCell(null)).toBe('""');
});
