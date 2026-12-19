import {
  type AdapterContext,
  type AdapterOutcome,
  retryable,
  runWithTimeout,
  sleep,
  success,
} from "../outcome";
import type { ExtractionInput, ExtractionOutput, ExtractionResult, Extractor } from "./port";

export type MockExtractorScenario = "success" | "malformed" | "fabricated_quote" | "rate_limited" | "hang";

export interface MockExtractorOptions {
  scenarios?: MockExtractorScenario[];
  latencyMs?: number;
}

/**
 * Deterministic stand-in for a model. It proves wiring and guardrails, not model
 * intelligence: it quotes the first sentence of each free-text answer and lists
 * empty answers as unknowns. It never infers numbers.
 */
export class MockExtractor implements Extractor {
  readonly name = "mock-extractor";
  readonly calls: ExtractionInput[] = [];
  private readonly queue: MockExtractorScenario[];

  constructor(private readonly options: MockExtractorOptions = {}) {
    this.queue = [...(options.scenarios ?? [])];
  }

  extract(ctx: AdapterContext, input: ExtractionInput): Promise<AdapterOutcome<ExtractionResult>> {
    return runWithTimeout(ctx, { sideEffect: false }, async (signal) => {
      this.calls.push(input);
      const scenario = this.queue.shift() ?? "success";
      if (this.options.latencyMs) await sleep(this.options.latencyMs, signal);
      if (scenario === "rate_limited") return retryable("rate_limited", "mock model rate limit", 1_000);
      if (scenario === "hang") {
        await sleep(ctx.timeoutMs * 10, signal);
      }
      const output: unknown =
        scenario === "malformed"
          ? { summary: 42, extractedFacts: "not-an-array" }
          : scenario === "fabricated_quote"
            ? withFabricatedQuote(input, buildOutput(input))
            : buildOutput(input);
      const inputChars = input.answers.reduce((n, a) => n + a.text.length, 0);
      return success({
        output,
        model: "mock-extractor-v1",
        promptVersion: "mock",
        usage: { inputTokens: Math.ceil(inputChars / 4), outputTokens: 0 },
      });
    });
  }
}

function firstSentence(text: string): string {
  const trimmed = text.trim();
  const match = /^[^.!?\n]{1,300}[.!?]?/.exec(trimmed);
  return (match?.[0] ?? trimmed.slice(0, 300)).trim();
}

function buildOutput(input: ExtractionInput): ExtractionOutput {
  const filled = input.answers.filter((a) => a.text.trim().length > 0);
  const empty = input.answers.filter((a) => a.text.trim().length === 0);
  return {
    extractedFacts: filled.map((a) => {
      const quote = firstSentence(a.text);
      return {
        field: a.questionId === "pain_details" ? "pain_obstacle" : "goal",
        value: quote.slice(0, 300),
        sourceQuestionId: a.questionId,
        exactQuote: quote,
        certainty: "ambiguous" as const,
      };
    }),
    painThemes: [],
    contradictions: [],
    unknowns: empty.map((a) => a.questionId),
    summary: filled.length > 0 ? "Mock summary: free-text answers were provided." : "No free-text answers.",
    suggestedQuestions: ["What would solving this be worth to your business in the next quarter?"],
  };
}

/** Adds a confident-looking fact whose quote does not appear in the input. */
function withFabricatedQuote(input: ExtractionInput, output: ExtractionOutput): ExtractionOutput {
  const fabricated = {
    field: "mentioned_budget" as const,
    value: "USD 50,000",
    sourceQuestionId: input.answers[0]?.questionId ?? "pain_details",
    exactQuote: "we have a $50k budget approved",
    certainty: "explicit" as const,
  };
  return { ...output, extractedFacts: [fabricated, ...output.extractedFacts] };
}
