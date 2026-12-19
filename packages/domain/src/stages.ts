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
  attempting_contact: "Attempting contact",
  contacted: "Contacted",
  verified_qualified: "Verified qualified",
  booked: "Booked",
  attended: "Attended",
  won: "Won",
  lost: "Lost",
  disqualified: "Disqualified",
  nurture: "Nurture",
  no_show: "No-show",
};
