import type { SourceLead } from "@leadops/domain";
import type { AdapterContext, AdapterOutcome } from "../outcome";

export interface FetchedLead extends SourceLead {
  /** Form the provider says this lead belongs to; callers must match it to the mapping. */
  formId: string;
}

/** Reads one lead from an external form provider. Read-only, so timeouts are retryable. */
export interface LeadSource {
  readonly name: string;
  fetchLead(ctx: AdapterContext, request: { leadId: string }): Promise<AdapterOutcome<FetchedLead>>;
}
