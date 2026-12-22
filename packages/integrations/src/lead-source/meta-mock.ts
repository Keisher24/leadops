import {
  type AdapterContext,
  type AdapterOutcome,
  permanent,
  retryable,
  runWithTimeout,
  success,
} from "../outcome";
import { parseMetaLead } from "./meta-graph";
import type { FetchedLead, LeadSource } from "./port";

export const META_FIXTURE_PAGE = "900000000000001";
export const META_FIXTURE_FORM = "900000000000002";

/**
 * Fixture ids are `9000` + a two-digit scenario + any digits, e.g. 900001123. The same id
 * always returns the same synthetic lead, in the documented Graph API response shape.
 */
export const META_SCENARIOS = {
  "01": "qualified",
  "02": "no_consent",
  "03": "unknown_option",
  "04": "missing_email",
  "05": "unavailable",
  "06": "deleted",
} as const;

export function metaFixture(leadId: string, createdTime: number): unknown {
  const scenario = META_SCENARIOS[leadId.slice(4, 6) as keyof typeof META_SCENARIOS];
  const field = (name: string, value: string) => ({ name, values: [value] });
  return {
    id: leadId,
    form_id: META_FIXTURE_FORM,
    ad_id: "900000000000009",
    created_time: new Date(createdTime * 1000).toISOString().replace(/\.\d+Z$/, "+0000"),
    field_data: [
      field("full_name", "Morgan Meta (synthetic)"),
      field("email", scenario === "missing_email" ? "" : `meta.${leadId}@native.example.test`),
      field("company_name", "Meta Fixture Plumbing (demo)"),
      field("business_stage", "Operating with customers"),
      field("marketing_budget", scenario === "unknown_option" ? "It depends" : "$2,000 to $4,999"),
      field("start_date", "Within 2 weeks"),
      field("who_decides", "I decide"),
      field("main_goal", "More qualified leads"),
      field("time_zone", "America/New_York"),
    ],
    custom_disclaimer_responses: [
      { checkbox_key: "team_follow_up", is_checked: scenario === "no_consent" ? "" : "1" },
    ],
  };
}

/** Mapping for the fixture form, stored by the seed exactly as an owner-approved one would be. */
export const META_FIXTURE_MAP = {
  questions: {
    full_name: { questionId: "full_name" },
    email: { questionId: "email" },
    company_name: { questionId: "company" },
    business_stage: {
      questionId: "operating_status",
      options: {
        "Operating with customers": "active",
        "Launching soon": "starting",
        "Still an idea": "idea",
      },
    },
    marketing_budget: {
      questionId: "business_budget",
      options: {
        "Under $500": "under_500",
        "$500 to $1,999": "500_1999",
        "$2,000 to $4,999": "2000_4999",
        "$5,000 or more": "5000_plus",
      },
    },
    start_date: {
      questionId: "buy_timeline",
      options: { "Within 2 weeks": "now_14d", "In 15 to 30 days": "15_30d", Later: "later" },
    },
    who_decides: {
      questionId: "decision_authority",
      options: { "I decide": "decision_maker", "I decide with others": "shared" },
    },
    main_goal: { questionId: "primary_goal", options: { "More qualified leads": "more_qualified_leads" } },
    time_zone: { questionId: "timezone" },
  },
  consents: { team_follow_up: { purpose: "human_follow_up" as const, copyVersion: "demo-meta-consent-v1" } },
};

export class MockMetaLeadSource implements LeadSource {
  readonly name = "mock-meta";
  constructor(private readonly options: { createdTime?: (leadId: string) => number } = {}) {}

  fetchLead(ctx: AdapterContext, { leadId }: { leadId: string }): Promise<AdapterOutcome<FetchedLead>> {
    return runWithTimeout(ctx, { sideEffect: false }, async () => {
      const scenario = /^9000\d{3,}$/.test(leadId)
        ? META_SCENARIOS[leadId.slice(4, 6) as keyof typeof META_SCENARIOS]
        : undefined;
      if (!scenario || scenario === "deleted") return permanent("provider_rejected", "no such fixture lead");
      if (scenario === "unavailable") return retryable("provider_unavailable", "mock provider returned 503");
      const created = this.options.createdTime?.(leadId) ?? Math.floor(Date.now() / 1000);
      const lead = parseMetaLead(metaFixture(leadId, created));
      return lead ? success(lead) : permanent("invalid_response", "fixture does not match the contract");
    });
  }
}
