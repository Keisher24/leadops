import { DEFAULT_FORM, selectOptionValues } from "@leadops/domain";
import { describe, expect, it } from "vitest";
import { createRng, generateSeedLeads, referencePersonas } from "./seed-data";

describe("generateSeedLeads", () => {
  it("is deterministic for a given seed", () => {
    expect(generateSeedLeads(40, 7)).toEqual(generateSeedLeads(40, 7));
    expect(generateSeedLeads(40, 7)).not.toEqual(generateSeedLeads(40, 8));
  });

  it("starts with the five reference personas", () => {
    const leads = generateSeedLeads(10);
    expect(leads.slice(0, 5).map((l) => l.persona)).toEqual(referencePersonas().map((p) => p.persona));
  });

  it("only uses synthetic contact details", () => {
    for (const lead of generateSeedLeads(200)) {
      expect(lead.email).toMatch(/@[a-z0-9.-]+\.example\.test$/);
      if (lead.phoneE164) expect(lead.phoneE164).toMatch(/^\+155555501\d\d$/);
      expect(lead.company).toContain("(demo)");
    }
  });

  it("produces unique emails", () => {
    const emails = generateSeedLeads(500).map((l) => l.email);
    expect(new Set(emails).size).toBe(emails.length);
  });

  it("only uses option values defined by the default form", () => {
    for (const lead of generateSeedLeads(200)) {
      for (const [qid, value] of Object.entries(lead.answers)) {
        const options = selectOptionValues(DEFAULT_FORM, qid);
        if (options.length > 0 && typeof value === "string") expect(options).toContain(value);
      }
    }
  });

  it("always records the requested guide delivery and never invents AI-call consent for personas without it", () => {
    for (const lead of generateSeedLeads(100)) expect(lead.consents).toContain("guide_delivery");
    const casey = referencePersonas().find((p) => p.persona === "casey_needs_review");
    expect(casey?.consents).not.toContain("ai_calls");
  });
});

describe("createRng", () => {
  it("returns values in [0, 1)", () => {
    const rng = createRng(1);
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
