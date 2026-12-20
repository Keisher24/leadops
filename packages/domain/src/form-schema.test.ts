import { describe, expect, it } from "vitest";
import { DEFAULT_FORM } from "./default-form";
import { formDefinitionSchema, getQuestion, selectOptionValues } from "./form-schema";

describe("DEFAULT_FORM", () => {
  it("contains every field from the build specification", () => {
    const ids = DEFAULT_FORM.questions.map((q) => q.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "full_name",
        "email",
        "phone",
        "company",
        "operating_status",
        "monthly_revenue_band",
        "business_budget",
        "buy_timeline",
        "decision_authority",
        "primary_goal",
        "pain_details",
        "prior_attempts",
        "desired_outcome",
        "contact_permissions",
        "timezone",
      ]),
    );
  });

  it("offers an explicit unknown option on uncertain business questions", () => {
    for (const qid of ["business_budget", "buy_timeline", "decision_authority"]) {
      const q = getQuestion(DEFAULT_FORM, qid);
      expect(q?.type).toBe("single_select");
      if (q?.type === "single_select") expect(q.options.some((o) => o.unknown)).toBe(true);
    }
  });

  it("keeps consent optional with separate purposes", () => {
    const q = getQuestion(DEFAULT_FORM, "contact_permissions");
    expect(q?.type).toBe("consent");
    if (q?.type === "consent") {
      expect(q.required).toBe(false);
      expect(q.purposes.map((p) => p.purpose)).toEqual(["human_follow_up", "ai_calls", "marketing_email"]);
    }
  });

  it("does not require a phone number (PDF-only path)", () => {
    expect(getQuestion(DEFAULT_FORM, "phone")?.required).toBe(false);
  });
});

describe("formDefinitionSchema", () => {
  const minimal = {
    key: "t_form",
    title: "Test",
    currency: "USD",
    steps: [{ id: "s1", title: "Step", questionIds: ["full_name"] }],
    questions: [{ id: "full_name", type: "text", label: "Name", required: true, maxLength: 50 }],
  };

  it("accepts a minimal valid form", () => {
    expect(formDefinitionSchema.safeParse(minimal).success).toBe(true);
  });

  it("rejects duplicate question ids", () => {
    const bad = { ...minimal, questions: [...minimal.questions, ...minimal.questions] };
    expect(formDefinitionSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects questions missing from steps or placed twice", () => {
    const orphan = {
      ...minimal,
      questions: [
        ...minimal.questions,
        { id: "company", type: "text", label: "Co", required: true, maxLength: 50 },
      ],
    };
    expect(formDefinitionSchema.safeParse(orphan).success).toBe(false);
    const twice = {
      ...minimal,
      steps: [...minimal.steps, { id: "s2", title: "Again", questionIds: ["full_name"] }],
    };
    expect(formDefinitionSchema.safeParse(twice).success).toBe(false);
  });

  it("rejects required consent (consent is never forced)", () => {
    const bad = {
      ...minimal,
      steps: [{ id: "s1", title: "Step", questionIds: ["full_name", "perm"] }],
      questions: [
        ...minimal.questions,
        {
          id: "perm",
          type: "consent",
          label: "Perm",
          required: true,
          copyVersion: "v1",
          purposes: [{ purpose: "ai_calls", label: "AI calls" }],
        },
      ],
    };
    expect(formDefinitionSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects duplicate select options and invalid currency", () => {
    const dupOptions = {
      ...minimal,
      questions: [
        {
          id: "full_name",
          type: "single_select",
          label: "Pick",
          required: true,
          options: [
            { value: "a", label: "A" },
            { value: "a", label: "A again" },
          ],
        },
      ],
    };
    expect(formDefinitionSchema.safeParse(dupOptions).success).toBe(false);
    expect(formDefinitionSchema.safeParse({ ...minimal, currency: "usd" }).success).toBe(false);
  });

  it("returns select option values or an empty list", () => {
    expect(selectOptionValues(DEFAULT_FORM, "business_budget")).toContain("5000_plus");
    expect(selectOptionValues(DEFAULT_FORM, "email")).toEqual([]);
  });
});
