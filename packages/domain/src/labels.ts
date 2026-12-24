import { FACTOR_LABELS, type Segment, segments } from "./crm";
import { DEFAULT_FORM } from "./default-form";
import { isSelect } from "./form-schema";
import { PIPELINE_STAGES, type PipelineStage, STAGE_LABELS } from "./stages";
import { timeZoneLabel } from "./time-zones";

/** Staff-facing wording for stored codes. Unknown codes fall back to readable text, never JSON. */
export const SEGMENT_LABELS: Record<Segment, string> = {
  qualified_now: "Qualified now",
  qualified_later: "Qualified later",
  review: "Needs review",
  budget_limited: "Budget limited",
  unsuitable: "Not a fit",
};

const SOURCES: Record<string, string> = {
  web_form: "Landing page",
  meta_instant_form: "Meta lead form",
  csv_import: "CSV import",
  manual: "Added by hand",
};

const EVENTS: Record<string, string> = {
  "lead.submitted": "Form submitted",
  "lead.resubmitted": "Form submitted again",
  "guide.accepted": "Guide email accepted",
  "guide.failed": "Guide email failed",
  "guide.needs_review": "Guide email uncertain",
  "guide.skipped": "Guide email skipped",
  "guide.retry_requested": "Guide email resent",
  "contact.identity_conflict": "Identity conflict found",
  "confirmation.simulated": "Booking confirmation simulated",
  "confirmation.withheld": "Booking confirmation withheld",
  csv_import: "Imported from CSV",
  note: "Note added",
  stage: "Stage changed",
  override: "Priority overridden",
  assign: "Assignment changed",
  claim: "Lead claimed",
  verify: "Fact verified",
  timezone: "Time zone set",
  permit_ai: "Permission for AI calls recorded",
  revoke_ai: "Permission for AI calls removed",
  "voice.requested": "AI call requested",
  "voice.approved": "AI call approved",
  "voice.declined": "AI call declined",
  "voice.cancelled": "AI call cancelled",
  "voice.closed": "AI call checked and closed",
  "voice.answer": "Answered on the AI call",
  permit: "Permission to contact recorded",
  revoke: "Permission to contact removed",
  suppress: "Marked do not contact",
  retry: "Text review retried",
  schedule: "Follow-up scheduled",
  complete: "Follow-up completed",
  answered: "Call answered",
  no_answer: "No answer",
  voicemail: "Voicemail left",
  failed: "Call failed",
  needs_human: "Needs a person",
  booked: "Meeting booked",
};

const ANSWERS: Record<string, string> = {
  full_name: "Name",
  email: "Email",
  phone: "Phone",
  company: "Company",
  operating_status: "Business",
  monthly_revenue_band: "Monthly revenue",
  business_budget: "Budget",
  buy_timeline: "Wants to start",
  decision_authority: "Who decides",
  primary_goal: "Main goals",
  primary_goal_other: "Other goal, in their words",
  pain_details: "Current problem",
  prior_attempts: "Tried so far",
  desired_outcome: "Hoped-for result",
  timezone: "Time zone",
  contact_permissions: "Agreed to",
  consent_method: "How they agreed",
};

const PURPOSES: Record<string, string> = {
  human_follow_up: "team follow-up",
  ai_calls: "AI calls",
  marketing_email: "marketing email",
};

/** How a lead told staff they agree to be contacted. Stored with the permission record. */
export const CONSENT_METHODS = {
  phone_call: "On a phone call",
  message: "By email or message",
  in_person: "In person",
  signed_form: "On a signed form",
} as const;
export type ConsentMethod = keyof typeof CONSENT_METHODS;
export const isConsentMethod = (value: string): value is ConsentMethod =>
  Object.hasOwn(CONSENT_METHODS, value);

/** "buy_timeline" to "Buy timeline". */
export function humanize(code: string): string {
  const text = code.replace(/[._]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const sourceLabel = (source: string) => SOURCES[source] ?? humanize(source);
export const eventLabel = (type: string) => EVENTS[type] ?? humanize(type);
export const answerLabel = (id: string) =>
  ANSWERS[id] ?? (Object.hasOwn(FACTOR_LABELS, id) ? FACTOR_LABELS[id as "fit"] : humanize(id));

/** One stored answer as a person would read it, or null when nothing was answered. */
export function answerText(id: string, value: unknown): string | null {
  const question = DEFAULT_FORM.questions.find((q) => q.id === id);
  const option = (v: unknown) =>
    isSelect(question) ? question.options.find((o) => o.value === v)?.label : undefined;
  if (Array.isArray(value)) {
    const items = value.map((v) => option(v) ?? PURPOSES[String(v)] ?? humanize(String(v)));
    return items.length ? items.join(", ") : id === "contact_permissions" ? "Nothing" : null;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value !== "string" || !value.trim()) return null;
  if (id === "consent_method" && isConsentMethod(value)) return CONSENT_METHODS[value];
  if (question?.type === "timezone") return timeZoneLabel(value);
  return option(value) ?? value;
}

/** Answered questions in form order, then anything the current form does not know. */
export function answerRows(answers: unknown): Array<{ id: string; label: string; text: string }> {
  const given = (answers ?? {}) as Record<string, unknown>;
  const known = Object.keys(ANSWERS);
  const ids = [
    ...known.filter((id) => Object.hasOwn(given, id)),
    ...Object.keys(given).filter((id) => !known.includes(id)),
  ];
  return ids.flatMap((id) => {
    const text = answerText(id, given[id]);
    return text === null ? [] : [{ id, label: answerLabel(id), text }];
  });
}

/** Where a submission came from: campaign link tags or the native form's ad. */
export function attributionRows(attribution: unknown): Array<{ id: string; label: string; text: string }> {
  const a = (attribution ?? {}) as Record<string, Record<string, unknown> | null | undefined>;
  const touch = (t: Record<string, unknown> | null | undefined) =>
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]
      .map((k) => t?.[k])
      .filter((v): v is string => typeof v === "string" && v !== "")
      .join(" / ");
  const first = touch(a.firstTouch);
  const last = touch(a.lastTouch);
  const native = a.native;
  return [
    ...(first && first !== last ? [{ id: "first", label: "First link", text: first }] : []),
    ...(last ? [{ id: "last", label: "Campaign link", text: last }] : []),
    ...(native ? [{ id: "native", label: "Meta ad", text: String(native.adId ?? "Not provided") }] : []),
  ];
}

/** "Contacted → Call booked" for events that changed something, or null. */
export function eventChange(type: string, stored: unknown): string | null {
  const details = (stored ?? {}) as Record<string, unknown>;
  if (type === "assign") return null;
  const field = typeof details.field === "string" ? details.field : null;
  const name = (v: unknown) => {
    if (typeof v !== "string" || !v) return null;
    if (field) return answerText(field, v);
    if ((PIPELINE_STAGES as readonly string[]).includes(v)) return STAGE_LABELS[v as PipelineStage];
    if ((segments as readonly string[]).includes(v)) return SEGMENT_LABELS[v as Segment];
    return humanize(v);
  };
  const to = name(details.to);
  if (!to || details.from === details.to) return null;
  const from = name(details.from);
  return `${field ? `${answerLabel(field)}: ` : ""}${from ? `${from} → ` : ""}${to}`;
}

/** The follow-up time an event set, or null. */
export function eventDue(stored: unknown): Date | null {
  const due = (stored as { due?: unknown } | null)?.due;
  const date = typeof due === "string" ? new Date(due) : null;
  return date && !Number.isNaN(+date) ? date : null;
}
