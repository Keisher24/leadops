import { z } from "zod";
import { type FormDefinition, selectOptionValues } from "./form-schema";

/**
 * Versioned qualification policy definition (data only). The evaluator that turns a
 * submission into eligibility/segment/score is implemented in M3; this module defines
 * and validates the owner-editable configuration it will consume.
 */

const optionList = z.array(z.string().min(1)).min(1);
const pointsMap = z.record(z.string(), z.number().int().min(0).max(100));

export const policyDefinitionSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/),
  formKey: z.string().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
  fit: z.object({
    questionId: z.string(),
    qualifyingOptions: optionList,
    goalQuestionId: z.string(),
    relevantGoalOptions: optionList,
    points: z.number().int().min(0).max(100),
  }),
  budget: z.object({
    questionId: z.string(),
    /** Options at or above the purchasing cutoff (e.g. >= USD 2,000). */
    qualifyingOptions: optionList,
    points: pointsMap,
  }),
  timeline: z.object({
    questionId: z.string(),
    /** Options that count as "qualified now" timing. */
    readyNowOptions: optionList,
    points: pointsMap,
  }),
  authority: z.object({
    questionId: z.string(),
    /** Options that establish authority for "qualified now". */
    establishedOptions: optionList,
    points: pointsMap,
  }),
  pain: z.object({
    specificObstaclePoints: z.number().int().min(0).max(100),
    businessConsequencePoints: z.number().int().min(0).max(100),
  }),
});

export type PolicyDefinition = z.infer<typeof policyDefinitionSchema>;

const maxOf = (points: Record<string, number>) => Math.max(0, ...Object.values(points));

/** Highest achievable score; must equal 100 so scores stay on a 0–100 scale. */
export function maxPolicyScore(policy: PolicyDefinition): number {
  return (
    policy.fit.points +
    maxOf(policy.budget.points) +
    maxOf(policy.timeline.points) +
    maxOf(policy.authority.points) +
    policy.pain.specificObstaclePoints +
    policy.pain.businessConsequencePoints
  );
}

/**
 * Checks that a policy only references questions/options that exist in the form it
 * targets and that its weights sum to 100. Returns a list of problems (empty = valid).
 */
export function validatePolicyAgainstForm(policy: PolicyDefinition, form: FormDefinition): string[] {
  const problems: string[] = [];
  if (policy.formKey !== form.key) {
    problems.push(`policy targets form ${policy.formKey}, got ${form.key}`);
  }
  if (policy.currency !== form.currency) {
    problems.push(`policy currency ${policy.currency} differs from form ${form.currency}`);
  }
  const checkOptions = (questionId: string, options: string[], where: string) => {
    const valid = selectOptionValues(form, questionId);
    if (valid.length === 0) {
      problems.push(`${where}: ${questionId} is not a single_select question in the form`);
      return;
    }
    for (const o of options) {
      if (!valid.includes(o)) problems.push(`${where}: unknown option ${questionId}.${o}`);
    }
  };
  checkOptions(policy.fit.questionId, policy.fit.qualifyingOptions, "fit");
  checkOptions(policy.fit.goalQuestionId, policy.fit.relevantGoalOptions, "fit.goal");
  checkOptions(
    policy.budget.questionId,
    [...policy.budget.qualifyingOptions, ...Object.keys(policy.budget.points)],
    "budget",
  );
  checkOptions(
    policy.timeline.questionId,
    [...policy.timeline.readyNowOptions, ...Object.keys(policy.timeline.points)],
    "timeline",
  );
  checkOptions(
    policy.authority.questionId,
    [...policy.authority.establishedOptions, ...Object.keys(policy.authority.points)],
    "authority",
  );
  const max = maxPolicyScore(policy);
  if (max !== 100) problems.push(`weights must sum to 100, got ${max}`);
  return problems;
}

/** Demo policy from docs/BUILD.md (fictional agency offer, USD). */
export const DEFAULT_POLICY: PolicyDefinition = policyDefinitionSchema.parse({
  key: "agency_demo_policy",
  formKey: "agency_guide_intake",
  currency: "USD",
  fit: {
    questionId: "operating_status",
    qualifyingOptions: ["active"],
    goalQuestionId: "primary_goal",
    relevantGoalOptions: [
      "more_qualified_leads",
      "lower_acquisition_cost",
      "launch_campaigns",
      "improve_conversion",
    ],
    points: 25,
  },
  budget: {
    questionId: "business_budget",
    qualifyingOptions: ["2000_4999", "5000_plus"],
    points: { under_500: 0, "500_1999": 10, "2000_4999": 25, "5000_plus": 25 },
  },
  timeline: {
    questionId: "buy_timeline",
    readyNowOptions: ["now_14d", "15_30d"],
    points: { now_14d: 20, "15_30d": 15, "31_90d": 8, later: 0 },
  },
  authority: {
    questionId: "decision_authority",
    establishedOptions: ["decision_maker", "shared"],
    points: { decision_maker: 10, shared: 7, researcher: 0 },
  },
  pain: { specificObstaclePoints: 10, businessConsequencePoints: 10 },
});
