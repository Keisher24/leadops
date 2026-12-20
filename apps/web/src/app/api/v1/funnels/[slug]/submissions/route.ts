import { ingestSubmission } from "@leadops/db";
import { MAX_SUBMISSION_BYTES, submissionRequestSchema } from "@leadops/domain";
import { isSameOrigin } from "@/lib/authz";
import { clientKey } from "@/lib/rate-limit";
import { getDb } from "@/lib/server/db";
import { env } from "@/lib/server/env";
import { correlationIdFrom, json, publicError, readJsonBody } from "@/lib/server/public-api";
import { submissionLimiter } from "@/lib/server/rate-limits";
import { receiptTokenFor } from "@/lib/server/receipts";

export const dynamic = "force-dynamic";

/**
 * Public funnel submission. Responds only after the transaction commits.
 * 201 new receipt · 200 idempotent replay · 400 malformed/rejected · 403 cross-origin ·
 * 404 unknown campaign · 409 idempotency or form-version conflict · 413 too large ·
 * 415 wrong content type · 422 invalid answers · 429 rate limited.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/funnels/[slug]/submissions">) {
  const config = env();
  // Browsers send Origin on POST; this blocks other sites from posting into the funnel.
  if (!isSameOrigin(request.headers, config.APP_URL)) {
    return publicError(403, "bad_origin", "Cross-origin submissions are not accepted.");
  }
  const limit = submissionLimiter().check(clientKey(request.headers));
  if (!limit.allowed) {
    return publicError(
      429,
      "rate_limited",
      "Too many submissions. Please wait a minute and try again.",
      {},
      {
        "Retry-After": String(limit.retryAfterSeconds),
      },
    );
  }

  const body = await readJsonBody(request, MAX_SUBMISSION_BYTES);
  if (!body.ok) return body.response;
  const parsed = submissionRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return publicError(400, "invalid_request", "The request is not in the expected format.", {
      issues: parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  if (parsed.data.website) {
    // Honeypot filled: almost certainly automated. Nothing is stored.
    return publicError(400, "rejected", "This submission could not be accepted.");
  }

  const { slug } = await ctx.params;
  const result = await ingestSubmission(getDb(), {
    slug,
    request: parsed.data,
    correlationId: correlationIdFrom(request.headers),
    resendWindowHours: config.GUIDE_RESEND_WINDOW_HOURS,
  });

  switch (result.kind) {
    case "not_found":
      return publicError(404, "not_found", "This campaign is not available.");
    case "invalid":
      return publicError(422, "invalid_answers", "Some answers need attention.", { fields: result.errors });
    case "idempotency_conflict":
      return publicError(
        409,
        "idempotency_conflict",
        "This request key was already used with different answers. Start a new submission.",
      );
    case "form_version_mismatch":
      return publicError(409, "form_version_changed", "The form was updated. Please reload and try again.", {
        currentVersion: result.currentVersion,
      });
    case "created":
    case "replayed": {
      const token = receiptTokenFor(result.submissionId, result.submittedAt);
      return json(
        {
          receipt: {
            token,
            confirmationPath: `/f/${slug}/thanks?r=${encodeURIComponent(token)}`,
            deliveryStatus: result.deliveryStatus,
            replayed: result.kind === "replayed",
          },
        },
        result.kind === "created" ? 201 : 200,
      );
    }
  }
}
