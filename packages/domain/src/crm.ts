import { z } from "zod";
import { DEFAULT_FORM } from "./default-form";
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
  new: ["attempting_contact", "contacted", "nurture", "disqualified"],
  attempting_contact: ["contacted", "lost", "nurture", "disqualified"],
  contacted: ["verified_qualified", "nurture", "lost", "disqualified"],
  verified_qualified: ["contacted", "nurture", "lost"],
  booked: ["attended", "no_show"],
  attended: ["won", "lost", "nurture"],
  won: [],
  lost: ["new"],
  disqualified: ["new"],
  nurture: ["new", "attempting_contact"],
  no_show: ["attempting_contact", "contacted", "lost"],
};
export const fields = DEFAULT_FORM.questions
  .filter((q) => q.type === "single_select" && q.id !== "monthly_revenue_band")
  .flatMap((q) => (q.type === "single_select" ? [q] : []));
export function qualify(
  p: PolicyDefinition,
  raw: Record<string, unknown>,
  verified: Record<string, string> = {},
  conflict = false,
) {
  const a = { ...raw, ...verified };
  const read = (id: string) => (typeof a[id] === "string" ? String(a[id]) : "");
  const status = read(p.fit.questionId),
    goal = read(p.fit.goalQuestionId),
    budget = read(p.budget.questionId),
    timeline = read(p.timeline.questionId),
    authority = read(p.authority.questionId);
  const unknown = fields
    .filter((f) => !f.options.some((o) => o.value === read(f.id) && !o.unknown && o.value !== "other"))
    .map((f) => f.id);
  const fit = p.fit.qualifyingOptions.includes(status) && p.fit.relevantGoalOptions.includes(goal);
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
  const factors = {
    fit: fit ? p.fit.points : 0,
    budget: points(p.budget.points, budget),
    timeline: points(p.timeline.points, timeline),
    authority: points(p.authority.points, authority),
    obstacle: verified.obstacle === "yes" ? p.pain.specificObstaclePoints : 0,
    impact: verified.impact === "yes" ? p.pain.businessConsequencePoints : 0,
  };
  return {
    segment,
    reason,
    eligibility: review ? "insufficient_information" : fit && enough ? "qualified" : "not_qualified",
    unknown: [...unknown, ...["obstacle", "impact"].filter((k) => !verified[k])],
    factors,
    score: Object.values(factors).reduce((a, b) => a + b, 0),
    budget,
    timeline,
  };
}
export type Assessment = ReturnType<typeof qualify> & { policy: string; submissionId: string };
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
