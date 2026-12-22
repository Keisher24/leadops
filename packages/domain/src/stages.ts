/**
 * Pipeline stages. Qualification (eligibility/segment/score) is tracked separately
 * from stage; transition rules are implemented with the CRM milestone (M3).
 */
export const PIPELINE_STAGES = [
  "new",
  "attempting_contact",
  "contacted",
  "verified_qualified",
  "booked",
  "attended",
  "won",
  "lost",
  "disqualified",
  "nurture",
  "no_show",
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const STAGE_LABELS: Record<PipelineStage, string> = {
  new: "New",
  attempting_contact: "Didn’t answer",
  contacted: "Contacted",
  verified_qualified: "Verified qualified",
  booked: "Call booked",
  attended: "Attended",
  won: "Won",
  lost: "Lost",
  disqualified: "Disqualified",
  nurture: "Follow-up",
  no_show: "No-show",
};

export const SALES_STAGES = ["attempting_contact", "contacted", "nurture", "booked", "won", "lost"] as const;
export function salesStage(stage: PipelineStage): PipelineStage {
  if (stage === "verified_qualified" || stage === "attended") return "contacted";
  if (stage === "disqualified") return "lost";
  if (stage === "no_show") return "nurture";
  return stage;
}
export function canBook(stage: PipelineStage) {
  return ["contacted", "nurture", "verified_qualified", "attended", "no_show"].includes(stage);
}
