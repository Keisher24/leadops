import {
  type ConsentLedgerPurpose,
  DEFAULT_FORM,
  type PipelineStage,
  selectOptionValues,
} from "@leadops/domain";

/**
 * Deterministic synthetic lead generator. Every person, company, email (reserved
 * `.test` TLD) and phone number (fictional 555-01xx range) is invented.
 */

export type SeedAnswers = Record<string, string | string[] | null>;

export interface SeedLead {
  fullName: string;
  email: string;
  phoneE164: string | null;
  company: string;
  timeZone: string;
  stage: PipelineStage;
  answers: SeedAnswers;
  consents: ConsentLedgerPurpose[];
  attribution: Record<string, string>;
  /** Minutes before the seed anchor time. */
  ageMinutes: number;
  /** Named reference scenario from docs/BUILD.md, if any. */
  persona?: string;
}

/** Small, seedable PRNG (mulberry32). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = [
  "Avery",
  "Blake",
  "Cameron",
  "Devon",
  "Emerson",
  "Finley",
  "Harper",
  "Jules",
  "Kendall",
  "Logan",
  "Morgan",
  "Noel",
  "Parker",
  "Quinn",
  "Reese",
  "Rowan",
  "Sage",
  "Skyler",
  "Tatum",
  "Winter",
];
const LAST = [
  "Abara",
  "Brennan",
  "Castellano",
  "Dube",
  "Eriksen",
  "Fontaine",
  "Gallo",
  "Haddad",
  "Ivanova",
  "Jensen",
  "Kowalczyk",
  "Lindqvist",
  "Moreau",
  "Nakamura",
  "Okafor",
  "Petrov",
  "Quiroga",
  "Rasmussen",
  "Sato",
  "Valdivia",
];
const COMPANY_A = [
  "Copper",
  "Harbor",
  "Juniper",
  "Lantern",
  "Meadow",
  "Orbit",
  "Pine",
  "Quarry",
  "Summit",
  "Tidewater",
];
const COMPANY_B = [
  "Dental Studio",
  "Fitness",
  "Home Services",
  "Landscaping",
  "Legal Group",
  "Bakery",
  "Physio Clinic",
  "Roofing",
  "Tutoring",
  "Auto Care",
];
const ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "Europe/London",
];
const PAINS = [
  "Our ads get clicks but most leads never answer the phone. We are paying for traffic that does not turn into booked calls.",
  "We rely on referrals and have no predictable pipeline, so some months we cannot keep the team busy.",
  "Leads come in from three places and nobody knows who followed up. We lose deals because of slow responses.",
  "Cost per lead doubled this year and we cannot tell which campaigns actually produce customers.",
  "",
];
const STAGES: Array<[PipelineStage, number]> = [
  ["new", 40],
  ["attempting_contact", 15],
  ["contacted", 12],
  // A booked lead must have a matching reservation.
  ["verified_qualified", 15],
  ["attended", 4],
  ["won", 3],
  ["lost", 3],
  ["nurture", 5],
  ["disqualified", 2],
  ["no_show", 1],
];
const SOURCES: Array<Record<string, string>> = [
  { utm_source: "demo", utm_medium: "paid_social", utm_campaign: "agency_guide" },
  {
    utm_source: "demo",
    utm_medium: "paid_social",
    utm_campaign: "agency_guide",
    utm_content: "vsl_variant_b",
  },
  { utm_source: "demo_newsletter", utm_medium: "email", utm_campaign: "agency_guide" },
  {},
];

function pick<T>(rng: () => number, items: readonly T[]): T {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) throw new Error("pick from empty list");
  return item;
}

function weighted<T>(rng: () => number, items: Array<[T, number]>): T {
  const total = items.reduce((n, [, w]) => n + w, 0);
  let r = rng() * total;
  for (const [item, w] of items) {
    r -= w;
    if (r < 0) return item;
  }
  const last = items[items.length - 1];
  if (!last) throw new Error("weighted pick from empty list");
  return last[0];
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.|\.$/g, "");

/** The five reference scenarios from docs/BUILD.md (synthetic). */
export function referencePersonas(): SeedLead[] {
  const base = {
    attribution: { utm_source: "demo", utm_medium: "paid_social", utm_campaign: "agency_guide" },
    stage: "new" as const,
    timeZone: "America/New_York",
  };
  return [
    {
      ...base,
      persona: "alex_qualified_now",
      fullName: "Alex Demo",
      email: "alex@harbor-roofing.example.test",
      phoneE164: "+15555550101",
      company: "Harbor Roofing (demo)",
      consents: ["guide_delivery", "human_follow_up", "ai_calls"],
      ageMinutes: 12,
      answers: {
        operating_status: "active",
        monthly_revenue_band: "50k_plus",
        business_budget: "5000_plus",
        buy_timeline: "now_14d",
        decision_authority: "decision_maker",
        primary_goal: "more_qualified_leads",
        pain_details:
          "Lead quality from our current ads is poor; most inquiries are outside our service area. We are wasting about $2k a month on leads we cannot serve.",
        prior_attempts: "Tried running Facebook ads ourselves for six months.",
        desired_outcome: "Ten qualified estimate requests per week.",
      },
    },
    {
      ...base,
      persona: "sam_qualified_later",
      fullName: "Sam Demo",
      email: "sam@juniper-physio.example.test",
      phoneE164: "+15555550102",
      company: "Juniper Physio Clinic (demo)",
      consents: ["guide_delivery", "human_follow_up"],
      ageMinutes: 95,
      answers: {
        operating_status: "active",
        monthly_revenue_band: "20k_50k",
        business_budget: "2000_4999",
        buy_timeline: "31_90d",
        decision_authority: "decision_maker",
        primary_goal: "launch_campaigns",
        pain_details: "We have never run paid campaigns and do not know where to start with targeting.",
        prior_attempts: "",
        desired_outcome: "A steady flow of new patient bookings.",
      },
    },
    {
      ...base,
      persona: "jordan_budget_limited",
      fullName: "Jordan Demo",
      email: "jordan@copper-bakery.example.test",
      phoneE164: "+15555550103",
      company: "Copper Bakery (demo)",
      consents: ["guide_delivery", "human_follow_up"],
      ageMinutes: 240,
      answers: {
        operating_status: "active",
        monthly_revenue_band: "under_10k",
        business_budget: "500_1999",
        buy_timeline: "now_14d",
        decision_authority: "decision_maker",
        primary_goal: "more_qualified_leads",
        pain_details:
          "Wholesale orders dried up and we are close to missing payroll. We need catering clients this month.",
        prior_attempts: "Posted on local groups.",
        desired_outcome: "Five recurring catering accounts.",
      },
    },
    {
      ...base,
      persona: "casey_needs_review",
      fullName: "Casey Demo",
      email: "casey@lantern-legal.example.test",
      phoneE164: null,
      company: "Lantern Legal Group (demo)",
      consents: ["guide_delivery"],
      ageMinutes: 600,
      answers: {
        operating_status: "active",
        monthly_revenue_band: "prefer_not",
        business_budget: "unsure",
        buy_timeline: "15_30d",
        decision_authority: "shared",
        primary_goal: "lower_acquisition_cost",
        pain_details: "Our cost per client is too high. We might invest $5k if ROI is proven.",
        prior_attempts: "",
        desired_outcome: "",
      },
    },
    {
      ...base,
      persona: "taylor_unsuitable",
      fullName: "Taylor Demo",
      email: "taylor@idea-stage.example.test",
      phoneE164: null,
      company: "Taylor's Idea (demo)",
      consents: ["guide_delivery"],
      ageMinutes: 1440,
      answers: {
        operating_status: "idea",
        monthly_revenue_band: null,
        business_budget: "under_500",
        buy_timeline: "later",
        decision_authority: "researcher",
        primary_goal: "other",
        primary_goal_other: "Just curious about marketing",
        pain_details: "",
        prior_attempts: "",
        desired_outcome: "",
      },
    },
  ];
}

export function generateSeedLeads(count: number, seed = 20261219): SeedLead[] {
  const rng = createRng(seed);
  const personas = referencePersonas();
  const leads: SeedLead[] = personas.slice(0, Math.min(count, personas.length));
  const option = (qid: string) => pick(rng, selectOptionValues(DEFAULT_FORM, qid));
  for (let i = leads.length; i < count; i++) {
    const first = pick(rng, FIRST);
    const last = pick(rng, LAST);
    const company = `${pick(rng, COMPANY_A)} ${pick(rng, COMPANY_B)} (demo)`;
    const hasPhone = rng() < 0.8;
    const consents: ConsentLedgerPurpose[] = ["guide_delivery"];
    if (rng() < 0.7) consents.push("human_follow_up");
    if (rng() < 0.3) consents.push("ai_calls");
    if (rng() < 0.4) consents.push("marketing_email");
    leads.push({
      fullName: `${first} ${last}`,
      // Index suffix keeps emails unique within the workspace.
      email: `${slug(first)}.${slug(last)}.${i}@${slug(company.replace(" (demo)", "")).replace(/\./g, "-")}.example.test`,
      phoneE164: hasPhone ? `+1555555${String(100 + (i % 100)).padStart(4, "0")}` : null,
      company,
      timeZone: pick(rng, ZONES),
      stage: weighted(rng, STAGES),
      consents,
      attribution: pick(rng, SOURCES),
      ageMinutes: Math.floor(rng() * 30 * 24 * 60),
      answers: {
        operating_status: weighted(rng, [
          ["active", 80],
          ["starting", 10],
          ["idea", 5],
          ["other", 5],
        ]),
        monthly_revenue_band: rng() < 0.85 ? option("monthly_revenue_band") : null,
        business_budget: option("business_budget"),
        buy_timeline: option("buy_timeline"),
        decision_authority: option("decision_authority"),
        primary_goal: option("primary_goal"),
        pain_details: pick(rng, PAINS),
        prior_attempts: "",
        desired_outcome: "",
      },
    });
  }
  return leads;
}
