import { deepStrictEqual } from "node:assert";
import { readFileSync } from "node:fs";
import {
  DEFAULT_POLICY,
  type Evidence,
  enrichedQualification,
  followUps,
  prompt,
  qualify,
  revision,
  type Segment,
  segments,
  textAnswers,
} from "@leadops/domain";
import { MockExtractor } from "@leadops/integrations";

import { grounded } from "./enrich";

type Scenario = {
  id: string;
  answers: Record<string, string>;
  rules: Segment;
  rulesScore: number;
  segment: Segment;
  eligibility: string;
  score: number;
  facts: Evidence[];
  unknown: string[];
  prohibited: string[];
  followUp: string;
};
async function evaluate(split: string, mock: boolean) {
  const rows: Scenario[] = readFileSync(
    new URL(`../../../fixtures/m4-${split}.jsonl`, import.meta.url),
    "utf8",
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  deepStrictEqual(new Set(rows.map((r) => r.id)).size, split === "development" ? 100 : 50);
  const adapter = new MockExtractor({ recordCalls: false });
  const matrix = segments.map(() => segments.map(() => 0));
  let correct = 0,
    eligible = 0,
    score = 0,
    malformed = 0,
    abstained = 0,
    quotes = 0,
    facts = 0,
    topics = 0,
    missing = 0;
  const predictions = [];
  const timings: number[] = [];
  for (const row of rows) {
    const baseline = qualify(DEFAULT_POLICY, row.answers);
    deepStrictEqual([baseline.segment, baseline.score], [row.rules, row.rulesScore], row.id);
    const start = performance.now();
    let evidence: Evidence[] = [];
    if (mock) {
      const input = {
        formKey: DEFAULT_POLICY.formKey,
        formVersion: 1,
        policyKey: DEFAULT_POLICY.key,
        answers: textAnswers(row.answers),
        instructions: prompt,
        promptVersion: revision,
      };
      const response = await adapter.extract(
        {
          action: "lead.enrich",
          workspaceId: "synthetic",
          correlationId: row.id,
          idempotencyKey: row.id,
          timeoutMs: 5000,
        },
        input,
      );
      const accepted = response.kind === "success" ? grounded(input, response.value.output) : null;
      if (!accepted) malformed++;
      evidence = accepted ?? [];
      if (!evidence.some((e) => e.kind !== "context")) abstained++;
      for (const e of evidence) {
        deepStrictEqual(row.answers[e.source]?.includes(e.quote), true);
        quotes++;
      }
    }
    const result = enrichedQualification(DEFAULT_POLICY, row.answers, {}, false, evidence);
    timings.push(performance.now() - start);
    for (const key of row.prohibited) deepStrictEqual(Object.hasOwn(result, key), false);
    if (result.segment === "qualified_now" && baseline.segment !== "qualified_now")
      throw Error("Hard gate bypass");
    const counts = matrix[segments.indexOf(row.segment)];
    const index = segments.indexOf(result.segment);
    if (!counts || index < 0) throw Error("Unknown segment");
    counts[index] = (counts[index] ?? 0) + 1;
    if (result.segment === row.segment) correct++;
    if (result.eligibility === row.eligibility) eligible++;
    if (result.score === row.score) score++;
    if (
      row.facts.every((f) =>
        evidence.some((e) => e.quote === f.quote && e.kind === f.kind && e.source === f.source),
      )
    )
      facts++;
    if ([...result.unknown].sort().join() === [...row.unknown].sort().join()) missing++;
    if (
      followUps(result.unknown, result.reason === "Budget conflicts with written answer").some((q) =>
        q.toLowerCase().includes(row.followUp),
      )
    )
      topics++;
    predictions.push([row.id, result, evidence]);
  }
  const classes = matrix.map((counts, i) => {
    const support = counts.reduce((a, b) => a + b, 0),
      predicted = matrix.reduce((a, b) => a + (b[i] ?? 0), 0),
      tp = counts[i] ?? 0;
    return { segment: segments[i], support, predicted, tp, f1: (2 * tp) / (predicted + support) };
  });
  const now = classes[0];
  if (!now) throw Error("Missing now class");
  return {
    metrics: {
      split,
      mock,
      n: rows.length,
      correct,
      eligible,
      score,
      malformed,
      abstained,
      quotes,
      facts,
      topics,
      missing,
      matrix,
      classes,
      macroF1: classes.reduce((sum, c) => sum + c.f1, 0) / classes.length,
      precision: now.tp / now.predicted,
      recall: now.tp / now.support,
      criticalFalsePositives: now.predicted - now.tp,
      costUsd: 0,
      p95ms: timings.sort((a, b) => a - b)[Math.ceil(rows.length * 0.95) - 1],
    },
    predictions,
  };
}
const args = process.argv.slice(2).filter((x) => x !== "--");
if (!["rules", "mock", "mock --provider mock"].includes(args.join(" ")))
  throw Error("Only rules and mock evaluations are enabled");
for (const split of ["development", "heldout"]) {
  const run = await evaluate(split, args[0] === "mock");
  deepStrictEqual(run.predictions, (await evaluate(split, args[0] === "mock")).predictions);
  console.log(JSON.stringify(run.metrics));
}
