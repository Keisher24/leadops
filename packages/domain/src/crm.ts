import { z } from "zod";
import { DEFAULT_FORM } from "./default-form";
import { isSelect } from "./form-schema";
import type { PolicyDefinition } from "./policy";
import type { PipelineStage } from "./stages";

export const segments = [
  "qualified_now",
  "qualified_later",
  "review",
  "budget_limited",
  "unsuitable",
] as const;
export type Segment = (typeof segments)[number];
export const transitions: Record<PipelineStage, PipelineStage[]> = {
  new: ["lost", "attempting_contact", "contacted", "nurture", "disqualified"],
  attempting_contact: ["contacted", "lost", "nurture", "disqualified"],
  contacted: ["won", "verified_qualified", "nurture", "lost", "disqualified"],
  verified_qualified: ["contacted", "nurture", "lost"],
  booked: ["attended", "no_show", "won", "lost", "contacted"],
  attended: ["won", "lost", "nurture"],
  won: [],
  lost: ["new"],
  disqualified: ["new"],
  nurture: ["new", "contacted", "won", "lost", "attempting_contact"],
  no_show: ["attempting_contact", "contacted", "lost"],
};
export const fields = DEFAULT_FORM.questions.filter(isSelect).filter((q) => q.id !== "monthly_revenue_band");
export const RUBRIC_REVISION = "rubric-v2";
export const PAIN_RATINGS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"] as const;
export const FACTOR_LABELS = {
  fit: "Fit",
  budget: "Budget",
  timeline: "Timeline",
  obstacle: "Obstacle",
  impact: "Business impact",
  authority: "Decision authority",
} as const;
const maxPoints = (points: Record<string, number>) => Math.max(0, ...Object.values(points));

function painPoints(value: string | undefined, max: number) {
  if (value === "yes") return max;
  if (value === "no" || !value) return 0;
  return PAIN_RATINGS.some((rating) => rating === value) ? Math.round((Number(value) * max) / 10) : 0;
}

export function qualify(
  p: PolicyDefinition,
  raw: Record<string, unknown>,
  verified: Record<string, string> = {},
  conflict = false,
) {
  const a = { ...raw, ...verified };
  const read = (id: string) => (typeof a[id] === "string" ? String(a[id]) : "");
  // Goals can be several. Leads added by hand, by CSV or before that change have one.
  const chosen = (id: string) => (Array.isArray(a[id]) ? a[id].map(String) : [read(id)]);
  const status = read(p.fit.questionId),
    relevantGoal = chosen(p.fit.goalQuestionId).some((g) => p.fit.relevantGoalOptions.includes(g)),
    budget = read(p.budget.questionId),
    timeline = read(p.timeline.questionId),
    authority = read(p.authority.questionId);
  const unknown = fields
    .filter(
      (f) => !f.options.some((o) => chosen(f.id).includes(o.value) && !o.unknown && o.value !== "other"),
    )
    .map((f) => f.id);
  const fit = p.fit.qualifyingOptions.includes(status) && relevantGoal;
  const enough = p.budget.qualifyingOptions.includes(budget);
  const soon = p.timeline.readyNowOptions.includes(timeline),
    decides = p.authority.establishedOptions.includes(authority);
  const review =
    conflict ||
    [p.fit.questionId, p.fit.goalQuestionId, p.budget.questionId].some((id) => unknown.includes(id));
  const segment: Segment = review
    ? "review"
    : !fit
      ? "unsuitable"
      : !enough
        ? "budget_limited"
        : soon && decides
          ? "qualified_now"
          : "qualified_later";
  const reason = conflict
    ? "Identity conflict"
    : review
      ? "Confirm missing fit or budget"
      : !fit
        ? "Outside target profile"
        : !enough
          ? "Below budget threshold"
          : !soon
            ? "Timing later or unknown"
            : !decides
              ? "Confirm decision authority"
              : "Budget, timing and authority match";
  const points = (map: Record<string, number>, value: string) =>
    Object.hasOwn(map, value) ? (map[value] ?? 0) : 0;
  const factorMaxima = {
    fit: p.fit.points,
    budget: maxPoints(p.budget.points),
    timeline: maxPoints(p.timeline.points),
    obstacle: p.pain.specificObstaclePoints,
    impact: p.pain.businessConsequencePoints,
    authority: maxPoints(p.authority.points),
  };
  const demo = p.key === "agency_demo_policy";
  const operatingMax = Math.round(p.fit.points * 0.6);
  const operatingFit = p.fit.qualifyingOptions.includes(status)
    ? operatingMax
    : demo && status === "starting"
      ? Math.round(operatingMax * 0.6)
      : demo && status === "idea"
        ? Math.round(operatingMax * 0.2)
        : 0;
  // One relevant goal earns the points. More goals never earn more.
  const goalFit = relevantGoal ? p.fit.points - operatingMax : 0;
  const factors = {
    fit: operatingFit + goalFit,
    budget:
      demo && budget === "under_500" && !points(p.budget.points, budget)
        ? Math.min(5, factorMaxima.budget)
        : points(p.budget.points, budget),
    timeline:
      demo && timeline === "later" && !points(p.timeline.points, timeline)
        ? Math.min(3, factorMaxima.timeline)
        : points(p.timeline.points, timeline),
    authority:
      demo && authority === "researcher" && !points(p.authority.points, authority)
        ? Math.min(3, factorMaxima.authority)
        : points(p.authority.points, authority),
    obstacle: painPoints(verified.obstacle, factorMaxima.obstacle),
    impact: painPoints(verified.impact, factorMaxima.impact),
  };
  return {
    segment,
    reason,
    eligibility: review ? "insufficient_information" : fit && enough ? "qualified" : "not_qualified",
    unknown: [...unknown, ...["obstacle", "impact"].filter((k) => !verified[k])],
    factors,
    factorMaxima,
    fitBreakdown: {
      operating: operatingFit,
      operatingMax,
      goal: goalFit,
      goalMax: p.fit.points - operatingMax,
    },
    score: Object.values(factors).reduce((a, b) => a + b, 0),
    budget,
    timeline,
  };
}
export type Assessment = ReturnType<typeof qualify> & {
  policy: string;
  submissionId: string;
  rubricRevision: string;
};
export const intakeSchema = z
  .object({
    full_name: z.string().trim().min(1).max(120),
    company: z.string().trim().min(1).max(160),
    email: z.email().max(254).toLowerCase(),
    operating_status: z.string().optional(),
    primary_goal: z.string().optional(),
    business_budget: z.string().optional(),
    buy_timeline: z.string().optional(),
    decision_authority: z.string().optional(),
  })
  .strict()
  .refine((row) =>
    fields.every((f) => {
      const v = Reflect.get(row, f.id);
      return !v || f.options.some((o) => o.value === v);
    }),
  );
