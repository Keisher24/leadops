import { z } from "zod";
import type { AdapterContext, AdapterOutcome } from "../outcome";

/**
 * Free-text extraction contract (docs/BUILD.md "AI extractor"). The extractor only
 * interprets text and cites evidence; it never scores, changes CRM state or calls tools.
 * Input deliberately excludes name, email and phone.
 */

export const EXTRACTABLE_FIELDS = [
  "statement",
  "pain_obstacle",
  "pain_consequence",
  "mentioned_budget",
  "mentioned_timeline",
  "decision_process",
  "goal",
] as const;
export type ExtractableField = (typeof EXTRACTABLE_FIELDS)[number];

export interface ExtractionInput {
  instructions?: string;
  promptVersion?: string;
  formKey: string;
  formVersion: number;
  policyKey: string;
  answers: Array<{ questionId: string; label: string; text: string }>;
}

const quote = z.string().min(1).max(500);

export const extractionOutputSchema = z
  .object({
    extractedFacts: z
      .array(
        z
          .object({
            field: z.enum(EXTRACTABLE_FIELDS),
            value: z.string().min(1).max(300),
            sourceQuestionId: z.string().min(1),
            exactQuote: quote,
            certainty: z.enum(["explicit", "ambiguous", "conflicting"]),
          })
          .strict(),
      )
      .max(30),
    painThemes: z.array(z.string().min(1).max(80)).max(10),
    contradictions: z
      .array(
        z
          .object({
            description: z.string().min(1).max(300),
            sourceQuestionIds: z.array(z.string()).min(1),
          })
          .strict(),
      )
      .max(10),
    unknowns: z.array(z.string().min(1).max(120)).max(20),
    summary: z.string().max(600),
    suggestedQuestions: z.array(z.string().min(1).max(300)).max(5),
  })
  .strict();

export type ExtractionOutput = z.infer<typeof extractionOutputSchema>;

export interface ExtractionResult {
  output: unknown;
  model: string;
  promptVersion: string;
  usage: { inputTokens: number; outputTokens: number };
}

export interface Extractor {
  readonly name: string;
  extract(ctx: AdapterContext, input: ExtractionInput): Promise<AdapterOutcome<ExtractionResult>>;
}

export type ExtractionValidation =
  { valid: true; output: ExtractionOutput } | { valid: false; errors: string[] };

/**
 * Backend guardrail applied to every extractor response, real or mock: schema-valid,
 * every cited question was part of the input, and every quote is an exact substring of
 * that answer. Model output is untrusted until it passes this check.
 */
export function validateExtraction(input: ExtractionInput, raw: unknown): ExtractionValidation {
  const parsed = extractionOutputSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  const answers = new Map(input.answers.map((a) => [a.questionId, a.text]));
  const errors: string[] = [];
  parsed.data.extractedFacts.forEach((fact, i) => {
    const text = answers.get(fact.sourceQuestionId);
    if (text === undefined) {
      errors.push(`extractedFacts.${i}: unknown source question ${fact.sourceQuestionId}`);
    } else if (!text.includes(fact.exactQuote)) {
      errors.push(`extractedFacts.${i}: quote is not an exact substring of ${fact.sourceQuestionId}`);
    }
  });
  parsed.data.contradictions.forEach((c, i) => {
    for (const qid of c.sourceQuestionIds) {
      if (!answers.has(qid)) errors.push(`contradictions.${i}: unknown source question ${qid}`);
    }
  });
  return errors.length > 0 ? { valid: false, errors } : { valid: true, output: parsed.data };
}
