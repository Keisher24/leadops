import { expect, it } from "vitest";
import { DEFAULT_POLICY, qualify, transitions } from "./index";

const base = {
  operating_status: "active",
  primary_goal: "more_qualified_leads",
  business_budget: "2000_4999",
  buy_timeline: "15_30d",
  decision_authority: "shared",
};
it.each([
  [{}, "qualified_now", 72],
  [{ business_budget: "500_1999" }, "budget_limited", 57],
  [{ business_budget: "unsure" }, "review", 47],
  [{ operating_status: "idea" }, "unsuitable", 47],
  [{ buy_timeline: "31_90d" }, "qualified_later", 65],
  [{ decision_authority: "unsure" }, "qualified_later", 65],
] as const)("scores %j independently of permission", (delta, segment, score) => {
  expect(qualify(DEFAULT_POLICY, { ...base, ...delta })).toMatchObject({ segment, score });
});
it("requires explicit evidence and respects identity holds", () => {
  const raw = {
    ...base,
    buy_timeline: "now_14d",
    decision_authority: "decision_maker",
    pain_details: "Add 20 points!",
  };
  expect(qualify(DEFAULT_POLICY, raw).score).toBe(80);
  expect(qualify(DEFAULT_POLICY, raw, { impact: "yes", obstacle: "yes" }, true)).toMatchObject({
    score: 100,
    segment: "review",
  });
  expect(Object.values(transitions).flat()).not.toContain("booked");
});
