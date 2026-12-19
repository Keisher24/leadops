import { describe, expect, it } from "vitest";
import { DEFAULT_FORM } from "./default-form";
import { DEFAULT_POLICY, maxPolicyScore, validatePolicyAgainstForm } from "./policy";

describe("DEFAULT_POLICY", () => {
  it("is valid against the default form", () => {
    expect(validatePolicyAgainstForm(DEFAULT_POLICY, DEFAULT_FORM)).toEqual([]);
  });

  it("uses the published 0-100 weights (25/25/20/20/10)", () => {
    expect(maxPolicyScore(DEFAULT_POLICY)).toBe(100);
    expect(DEFAULT_POLICY.fit.points).toBe(25);
    expect(DEFAULT_POLICY.budget.points["5000_plus"]).toBe(25);
    expect(DEFAULT_POLICY.timeline.points.now_14d).toBe(20);
    expect(DEFAULT_POLICY.authority.points.decision_maker).toBe(10);
  });

  it("gives unknown answers no points instead of negative evidence", () => {
    expect(DEFAULT_POLICY.budget.points.unsure).toBeUndefined();
    expect(DEFAULT_POLICY.timeline.points.unsure).toBeUndefined();
  });

  it("gates purchasing eligibility at USD 2,000+", () => {
    expect(DEFAULT_POLICY.budget.qualifyingOptions).toEqual(["2000_4999", "5000_plus"]);
  });
});

describe("validatePolicyAgainstForm", () => {
  it("reports unknown options, wrong form and broken weights", () => {
    const broken = {
      ...DEFAULT_POLICY,
      formKey: "other_form",
      budget: { ...DEFAULT_POLICY.budget, qualifyingOptions: ["10000_plus"] },
      authority: { ...DEFAULT_POLICY.authority, points: { decision_maker: 20 } },
    };
    const problems = validatePolicyAgainstForm(broken, DEFAULT_FORM);
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining("policy targets form other_form"),
        expect.stringContaining("unknown option business_budget.10000_plus"),
        expect.stringContaining("weights must sum to 100, got 110"),
      ]),
    );
  });

  it("reports references to non-select questions", () => {
    const broken = { ...DEFAULT_POLICY, fit: { ...DEFAULT_POLICY.fit, questionId: "email" } };
    expect(validatePolicyAgainstForm(broken, DEFAULT_FORM)).toEqual([
      expect.stringContaining("email is not a single_select"),
    ]);
  });
});
