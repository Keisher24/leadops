import { z } from "zod";
import { TIME_ZONE_COUNTRIES } from "./time-zones";

/**
 * Versioned intake form definition. Published versions are immutable (enforced in the
 * database layer); old submissions stay readable against the version they used.
 */

const id = z.string().regex(/^[a-z][a-z0-9_]{1,63}$/, "ids are lower_snake_case");
const optionValue = z.string().regex(/^[a-z0-9_]{1,64}$/, "option values are lower_snake_case");

export const selectOptionSchema = z.object({
  value: optionValue,
  label: z.string().min(1).max(200),
  /** Marks options that mean "the prospect does not know / prefers not to say". */
  unknown: z.boolean().optional(),
});

const baseQuestion = {
  id,
  label: z.string().min(1).max(300),
  help: z.string().max(500).optional(),
  required: z.boolean(),
};

export const CONSENT_PURPOSES = ["human_follow_up", "ai_calls", "marketing_email"] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];
/**
 * Purposes recorded in the consent ledger. Guide delivery is requested by submitting the
 * form (not an optional checkbox) and is recorded separately from follow-up permissions.
 */
export const CONSENT_LEDGER_PURPOSES = ["guide_delivery", ...CONSENT_PURPOSES] as const;
export type ConsentLedgerPurpose = (typeof CONSENT_LEDGER_PURPOSES)[number];

export const questionSchema = z.discriminatedUnion("type", [
  z.object({
    ...baseQuestion,
    type: z.literal("text"),
    maxLength: z.number().int().min(1).max(500),
  }),
  z.object({
    ...baseQuestion,
    type: z.literal("long_text"),
    /** Applied only when the optional field is filled. */
    minLength: z.number().int().min(0).max(2000).optional(),
    maxLength: z.number().int().min(1).max(5000),
  }),
  z.object({ ...baseQuestion, type: z.literal("email") }),
  z.object({ ...baseQuestion, type: z.literal("phone") }),
  z.object({
    ...baseQuestion,
    type: z.literal("timezone"),
    /** Limits the choices to these countries. Forms without it accept any time zone. */
    countries: z.array(z.enum(TIME_ZONE_COUNTRIES)).min(1).optional(),
  }),
  z.object({
    ...baseQuestion,
    type: z.literal("single_select"),
    options: z.array(selectOptionSchema).min(2).max(30),
    allowOther: z.boolean().optional(),
  }),
  /** Choose one or more. Stored as a list, even for a single choice. */
  z.object({
    ...baseQuestion,
    type: z.literal("multi_select"),
    options: z.array(selectOptionSchema).min(2).max(30),
    allowOther: z.boolean().optional(),
  }),
  z.object({
    ...baseQuestion,
    type: z.literal("consent"),
    /** Version of the consent copy shown, recorded with every consent event. */
    copyVersion: z.string().min(1).max(64),
    purposes: z
      .array(z.object({ purpose: z.enum(CONSENT_PURPOSES), label: z.string().min(1).max(500) }))
      .min(1),
  }),
]);

export type Question = z.infer<typeof questionSchema>;
export type QuestionType = Question["type"];
export type SelectQuestion = Extract<Question, { type: "single_select" | "multi_select" }>;
export const isSelect = (q: Question | undefined): q is SelectQuestion =>
  q?.type === "single_select" || q?.type === "multi_select";

export const formDefinitionSchema = z
  .object({
    key: id,
    title: z.string().min(1).max(200),
    currency: z.string().regex(/^[A-Z]{3}$/, "ISO 4217 currency code"),
    steps: z
      .array(z.object({ id, title: z.string().min(1).max(120), questionIds: z.array(id).min(1) }))
      .min(1),
    questions: z.array(questionSchema).min(1),
  })
  .superRefine((form, ctx) => {
    const ids = new Set<string>();
    for (const q of form.questions) {
      if (ids.has(q.id)) ctx.addIssue({ code: "custom", message: `duplicate question id ${q.id}` });
      ids.add(q.id);
      if (isSelect(q)) {
        const values = q.options.map((o) => o.value);
        if (new Set(values).size !== values.length) {
          ctx.addIssue({ code: "custom", message: `duplicate option value in ${q.id}` });
        }
      }
      if (q.type === "consent" && q.required) {
        // Consent is never inferred or forced: each purpose is a separate, unchecked choice.
        ctx.addIssue({ code: "custom", message: `consent question ${q.id} must not be required` });
      }
      if (q.type === "long_text" && q.minLength !== undefined && q.minLength > q.maxLength) {
        ctx.addIssue({ code: "custom", message: `minLength exceeds maxLength in ${q.id}` });
      }
    }
    const placed = new Map<string, number>();
    for (const step of form.steps) {
      for (const qid of step.questionIds) {
        if (!ids.has(qid)) {
          ctx.addIssue({ code: "custom", message: `step ${step.id} references unknown ${qid}` });
        }
        placed.set(qid, (placed.get(qid) ?? 0) + 1);
      }
    }
    for (const qid of ids) {
      const count = placed.get(qid) ?? 0;
      if (count !== 1) {
        ctx.addIssue({
          code: "custom",
          message: `question ${qid} must appear in exactly one step (found ${count})`,
        });
      }
    }
  });

export type FormDefinition = z.infer<typeof formDefinitionSchema>;

export function getQuestion(form: FormDefinition, questionId: string): Question | undefined {
  return form.questions.find((q) => q.id === questionId);
}

export function selectOptionValues(form: FormDefinition, questionId: string): string[] {
  const q = getQuestion(form, questionId);
  return isSelect(q) ? q.options.map((o) => o.value) : [];
}
