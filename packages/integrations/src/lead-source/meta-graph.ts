import { z } from "zod";
import {
  type AdapterContext,
  type AdapterOutcome,
  permanent,
  retryable,
  runWithTimeout,
  success,
} from "../outcome";
import type { FetchedLead, LeadSource } from "./port";

const id = z.string().regex(/^\d{1,30}$/);
const responseSchema = z.object({
  id,
  form_id: id,
  created_time: z.string(),
  ad_id: id.optional(),
  field_data: z.array(z.object({ name: z.string(), values: z.array(z.string()) })).max(200),
  custom_disclaimer_responses: z
    .array(z.object({ checkbox_key: z.string(), is_checked: z.union([z.string(), z.boolean()]) }))
    .optional(),
});

/** Converts a lead retrieval response. Shared by the live client and the fixture source. */
export function parseMetaLead(json: unknown): FetchedLead | null {
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success) return null;
  const v = parsed.data;
  // Documented format is 2015-02-28T08:49:14+0000: normalize the offset for Date.
  const submittedAt = new Date(v.created_time.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
  if (Number.isNaN(+submittedAt)) return null;
  return {
    externalId: v.id,
    formId: v.form_id,
    submittedAt,
    fields: Object.fromEntries(v.field_data.map((f) => [f.name, f.values])),
    checkedConsents: (v.custom_disclaimer_responses ?? [])
      .filter((c) => c.is_checked === true || c.is_checked === "1" || c.is_checked === "true")
      .map((c) => c.checkbox_key),
    campaignRef: v.ad_id ? { adId: v.ad_id } : null,
  };
}

/**
 * Live Graph API reader. Disabled unless META_PROVIDER=graph and LIVE_INTEGRATIONS_ENABLED=true.
 * Tested against documented response fixtures only; it has not been run against a real Page.
 */
export class MetaGraphLeadSource implements LeadSource {
  readonly name = "meta-graph";
  constructor(private readonly options: { accessToken: string; version: string; fetch?: typeof fetch }) {}

  fetchLead(ctx: AdapterContext, { leadId }: { leadId: string }): Promise<AdapterOutcome<FetchedLead>> {
    return runWithTimeout(ctx, { sideEffect: false }, async (signal) => {
      // The host is fixed and the id is digits only, so event data cannot redirect the request.
      if (!id.safeParse(leadId).success) return permanent("invalid_lead_id", "lead id must be numeric");
      const url = new URL(`https://graph.facebook.com/${this.options.version}/${leadId}`);
      url.searchParams.set("fields", "id,form_id,created_time,ad_id,field_data,custom_disclaimer_responses");
      // Documented way to pass the token. Never log this URL.
      url.searchParams.set("access_token", this.options.accessToken);
      let response: Response;
      try {
        response = await (this.options.fetch ?? fetch)(url, { signal, redirect: "error" });
      } catch {
        // The underlying message can contain the request URL, and with it the token.
        return retryable("provider_unreachable", "request to the provider failed");
      }
      if (response.status === 429) return retryable("rate_limited", "provider rate limit", 60_000);
      if (response.status >= 500)
        return retryable("provider_unavailable", `provider returned ${response.status}`);
      if (!response.ok) {
        // Meta reports throttling and temporary faults as 4xx bodies flagged is_transient.
        const body = z
          .object({ error: z.object({ is_transient: z.boolean().optional() }) })
          .safeParse(await response.json().catch(() => null));
        if (body.success && body.data.error.is_transient)
          return retryable("provider_unavailable", "provider reported a transient error");
        return permanent("provider_rejected", `provider returned ${response.status}`);
      }
      const lead = parseMetaLead(await response.json().catch(() => null));
      return lead ? success(lead) : permanent("invalid_response", "lead response did not match the contract");
    });
  }
}
