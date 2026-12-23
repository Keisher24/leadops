import { z } from "zod";
import { type CleanAnswers, type NormalizedContact, otherKey, validateSubmission } from "./answers";
import { CONSENT_PURPOSES, type ConsentPurpose, type FormDefinition } from "./form-schema";

/**
 * Maps an external native form onto a published LeadOps form. Owners approve one mapping
 * per provider form; anything it does not list is ignored and reported, never guessed.
 */
export const sourceFieldMapSchema = z
  .object({
    /** Provider field name -> question, with provider option -> LeadOps option for selects. */
    questions: z.record(
      z.string().min(1).max(200),
      z
        .object({
          questionId: z.string().min(1).max(64),
          options: z.record(z.string().max(300), z.string().max(64)).optional(),
        })
        .strict(),
    ),
    /** Provider checkbox key -> one explicit permission and the wording version shown. */
    consents: z.record(
      z.string().min(1).max(200),
      z.object({ purpose: z.enum(CONSENT_PURPOSES), copyVersion: z.string().min(1).max(64) }).strict(),
    ),
  })
  .strict();
export type SourceFieldMap = z.infer<typeof sourceFieldMapSchema>;

/** A provider lead reduced to what LeadOps needs, before any mapping is applied. */
export interface SourceLead {
  externalId: string;
  submittedAt: Date;
  fields: Record<string, string[]>;
  /** Only checkboxes the provider reports as ticked. */
  checkedConsents: string[];
  /** Ad identifiers for attribution; null for organic leads. */
  campaignRef: { campaignId?: string; adsetId?: string; adId?: string } | null;
}

export type MappedLead =
  | {
      ok: true;
      answers: CleanAnswers;
      normalized: NormalizedContact;
      consents: Array<{ purpose: ConsentPurpose; copyVersion: string }>;
      issues: string[];
    }
  | { ok: false; issues: string[] };

/**
 * Native forms rarely ask every question, so missing or unrecognized answers become
 * unknowns (which route to review) instead of rejecting the lead. A name and a valid email
 * are still required. Issues are codes only, never submitted values.
 */
export function mapSourceLead(form: FormDefinition, map: SourceFieldMap, lead: SourceLead): MappedLead {
  const issues: string[] = [];
  const raw: Record<string, unknown> = {};
  for (const [name, values] of Object.entries(lead.fields)) {
    const target = Object.hasOwn(map.questions, name) ? map.questions[name] : undefined;
    const value = values.find((v) => v.trim());
    if (!target) {
      issues.push("field_unmapped");
      continue;
    }
    if (!value) continue;
    if (form.questions.find((q) => q.id === target.questionId)?.type === "multi_select") {
      const { options } = target;
      const chosen = values
        .filter((v) => v.trim())
        .flatMap((v) => (!options ? [v] : Object.hasOwn(options, v) ? [options[v]] : []));
      if (chosen.length < values.filter((v) => v.trim()).length)
        issues.push(`option_unmapped:${target.questionId}`);
      if (chosen.length) raw[target.questionId] = chosen;
      continue;
    }
    if (target.options) {
      const option = Object.hasOwn(target.options, value) ? target.options[value] : undefined;
      if (option) raw[target.questionId] = option;
      else issues.push(`option_unmapped:${target.questionId}`);
    } else raw[target.questionId] = value;
  }
  // Permission is accepted only from an explicitly mapped, ticked checkbox.
  const consentQuestion = form.questions.find((q) => q.type === "consent")?.id;
  if (consentQuestion) delete raw[consentQuestion];

  const identity = (q: FormDefinition["questions"][number]) => q.id === "full_name" || q.type === "email";
  const lenient = {
    ...form,
    questions: form.questions.map((q) => (identity(q) ? q : { ...q, required: false })),
  } as FormDefinition;
  let result = validateSubmission(lenient, raw);
  if (!result.ok) {
    for (const id of Object.keys(result.errors)) {
      const question = form.questions.find((q) => q.id === id);
      if (question && identity(question)) return { ok: false, issues: [`${id}_invalid`] };
      issues.push(`answer_invalid:${question ? id : "unknown_question"}`);
      delete raw[id];
      delete raw[otherKey(id)];
    }
    result = validateSubmission(lenient, raw);
    if (!result.ok) return { ok: false, issues: ["form_unusable"] };
  }
  const consents = lead.checkedConsents.flatMap((k) => {
    const mapped = Object.hasOwn(map.consents, k) ? map.consents[k] : undefined;
    if (!mapped) issues.push("consent_unmapped");
    return mapped ? [mapped] : [];
  });
  const unique = [...new Map(consents.map((c) => [c.purpose, c])).values()];
  return {
    ok: true,
    answers: {
      ...result.answers,
      ...(consentQuestion && { [consentQuestion]: unique.map((c) => c.purpose) }),
    },
    normalized: { ...result.normalized, consents: unique.map((c) => c.purpose) },
    consents: unique,
    issues: [...new Set(issues)],
  };
}
