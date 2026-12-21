import { assess, schema } from "@leadops/db";
import {
  classify,
  type Enrichment,
  type Evidence,
  evidenceStrength,
  type JobPayload,
  model,
  prompt,
  revision,
  sentences,
  textAnswers,
} from "@leadops/domain";
import { type ExtractionInput, type Extractor, validateExtraction } from "@leadops/integrations";
import { and, eq } from "drizzle-orm";
import type { HandlerResult, JobContext } from "./handlers";

export function grounded(input: ExtractionInput, raw: unknown): Evidence[] | null {
  const result = validateExtraction(input, raw);
  if (!result.valid) return null;
  const evidence: Evidence[] = [];
  for (const fact of result.output.extractedFacts) {
    const source = fact.sourceQuestionId,
      quote = fact.exactQuote;
    const answer = input.answers.find((a) => a.questionId === source);
    if (!answer || !sentences(answer.text).includes(quote) || fact.value !== quote) return null;
    if (fact.field !== "statement") return null;
    if (!evidence.some((item) => item.quote === quote && item.source === source)) {
      const kind = classify(source, quote);
      evidence.push({ kind, quote, source, strength: evidenceStrength(kind, quote) });
    }
  }
  return evidence;
}

export async function enrich(
  { leadId, submissionId }: JobPayload<"lead.enrich">,
  ctx: JobContext,
  extractor: Extractor,
): Promise<HandlerResult> {
  const { workspaceId, db, attempt } = ctx;
  if (!workspaceId) return { kind: "permanent", error: "missing_workspace" };
  const { lead, submission, formVersion, campaign, policyVersion } = schema;
  const scope = and(eq(lead.workspaceId, workspaceId), eq(lead.id, leadId));
  const [row] = await db
    .select({
      state: lead.enrichment,
      answers: submission.answers,
      formKey: formVersion.formKey,
      formVersion: formVersion.version,
      policyKey: policyVersion.policyKey,
    })
    .from(lead)
    .innerJoin(
      submission,
      and(
        eq(submission.leadId, lead.id),
        eq(submission.id, submissionId),
        eq(submission.workspaceId, workspaceId),
      ),
    )
    .innerJoin(formVersion, eq(formVersion.id, submission.formVersionId))
    .innerJoin(campaign, eq(campaign.id, lead.campaignId))
    .innerJoin(policyVersion, eq(policyVersion.id, campaign.policyVersionId))
    .where(scope);
  if (!row) return { kind: "permanent", error: "submission_missing" };
  const state = row.state;
  if (!state || state.submissionId !== submissionId || state.status === "ready" || state.status === "empty")
    return { kind: "success" };
  const input: ExtractionInput = {
    instructions: prompt,
    promptVersion: revision,
    formKey: row.formKey,
    formVersion: row.formVersion,
    policyKey: row.policyKey,
    answers: textAnswers(row.answers as Record<string, unknown>),
  };
  const start = performance.now();
  let evidence: Evidence[] | null = null;
  let usage: Enrichment["usage"];
  let error = "extractor_unavailable",
    retry = true;
  try {
    const result = await extractor.extract(
      {
        workspaceId,
        action: "lead.enrich",
        correlationId: ctx.correlationId,
        idempotencyKey: `${leadId}:${state.hash}`,
        timeoutMs: 5000,
      },
      input,
    );
    if (result.kind === "success") {
      const value = result.value;
      if (value.model === model && value.promptVersion === revision) {
        evidence = grounded(input, value.output);
        usage = value.usage;
      }
      error = "invalid_evidence";
    } else {
      retry = result.kind === "retryable";
      error = retry ? "extractor_busy" : "extractor_rejected";
    }
  } catch {
    /* Provider diagnostics can contain private text. */
  }
  const next: Enrichment = {
    ...state,
    attempt,
    status: evidence ? "ready" : retry && attempt < ctx.maxAttempts ? "retrying" : "failed",
    error: evidence ? undefined : error,
    durationMs: Math.round(performance.now() - start),
    costUsd: 0,
    usage,
    evidence: evidence ?? [],
  };
  return db.transaction(async (tx) => {
    const [current] = await tx.select({ state: lead.enrichment }).from(lead).where(scope).for("update");
    const latest = current?.state;
    if (
      !latest ||
      latest.submissionId !== submissionId ||
      latest.hash !== state.hash ||
      latest.status === "ready" ||
      latest.attempt > attempt
    )
      return { kind: "success" } as const;
    await tx.update(lead).set({ enrichment: next, updatedAt: lead.updatedAt }).where(scope);
    if (evidence) {
      await assess(tx, workspaceId, leadId, submissionId);
      return { kind: "success" } as const;
    }
    return retry ? ({ kind: "retryable", error } as const) : ({ kind: "permanent", error } as const);
  });
}
