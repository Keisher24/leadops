import { type FormDefinition, formDefinitionSchema } from "./form-schema";

/**
 * Default intake form for the fictional demo offer: a B2B growth agency selling a
 * USD 2,000+ marketing service. All copy is placeholder content pending owner input.
 */
export const DEFAULT_FORM: FormDefinition = formDefinitionSchema.parse({
  key: "agency_guide_intake",
  title: "Free growth guide: tell us about your business",
  currency: "USD",
  steps: [
    { id: "about_you", title: "About you", questionIds: ["full_name", "email", "phone", "company"] },
    {
      id: "your_business",
      title: "Your business",
      questionIds: [
        "operating_status",
        "monthly_revenue_band",
        "business_budget",
        "buy_timeline",
        "decision_authority",
      ],
    },
    {
      id: "your_goals",
      title: "Your goals",
      questionIds: ["primary_goal", "pain_details", "prior_attempts", "desired_outcome"],
    },
    { id: "preferences", title: "Contact preferences", questionIds: ["timezone", "contact_permissions"] },
  ],
  questions: [
    { id: "full_name", type: "text", label: "Full name", required: true, maxLength: 120 },
    { id: "email", type: "email", label: "Work email", required: true },
    {
      id: "phone",
      type: "phone",
      label: "Phone number",
      help: "Only needed if you would like us to call you. You can get the guide without it.",
      required: false,
    },
    { id: "company", type: "text", label: "Company name", required: true, maxLength: 160 },
    {
      id: "operating_status",
      type: "single_select",
      label: "Which best describes your business today?",
      required: true,
      options: [
        { value: "active", label: "Operating with customers" },
        { value: "starting", label: "Launching soon" },
        { value: "idea", label: "Still an idea" },
        { value: "other", label: "Other" },
      ],
    },
    {
      id: "monthly_revenue_band",
      type: "single_select",
      label: "Approximate monthly revenue",
      required: false,
      options: [
        { value: "under_10k", label: "Under $10k" },
        { value: "10k_20k", label: "$10k–$20k" },
        { value: "20k_50k", label: "$20k–$50k" },
        { value: "50k_plus", label: "$50k+" },
        { value: "prefer_not", label: "Prefer not to say", unknown: true },
      ],
    },
    {
      id: "business_budget",
      type: "single_select",
      label: "What could your business invest in marketing help?",
      help: "Prospective business spend, not personal finances.",
      required: true,
      options: [
        { value: "under_500", label: "Under $500" },
        { value: "500_1999", label: "$500–$1,999" },
        { value: "2000_4999", label: "$2,000–$4,999" },
        { value: "5000_plus", label: "$5,000+" },
        { value: "unsure", label: "Not sure yet", unknown: true },
      ],
    },
    {
      id: "buy_timeline",
      type: "single_select",
      label: "When would you like to start?",
      required: true,
      options: [
        { value: "now_14d", label: "Within 2 weeks" },
        { value: "15_30d", label: "In 15–30 days" },
        { value: "31_90d", label: "In 1–3 months" },
        { value: "later", label: "Later than 3 months" },
        { value: "unsure", label: "Not sure yet", unknown: true },
      ],
    },
    {
      id: "decision_authority",
      type: "single_select",
      label: "Who decides on marketing spend?",
      required: true,
      options: [
        { value: "decision_maker", label: "I decide" },
        { value: "shared", label: "I decide with others" },
        { value: "researcher", label: "I'm researching for someone else" },
        { value: "unsure", label: "Not sure", unknown: true },
      ],
    },
    {
      id: "primary_goal",
      type: "single_select",
      label: "What is your main goal right now?",
      required: true,
      allowOther: true,
      options: [
        { value: "more_qualified_leads", label: "More qualified leads" },
        { value: "lower_acquisition_cost", label: "Lower cost per customer" },
        { value: "launch_campaigns", label: "Launch paid campaigns" },
        { value: "improve_conversion", label: "Convert more of my traffic" },
        { value: "other", label: "Something else" },
      ],
    },
    {
      id: "pain_details",
      type: "long_text",
      label: "What is getting in the way?",
      help: "Specifics help us prepare: what have you noticed, and what is it costing you?",
      required: false,
      minLength: 20,
      maxLength: 2000,
    },
    {
      id: "prior_attempts",
      type: "long_text",
      label: "What have you tried so far?",
      required: false,
      maxLength: 2000,
    },
    {
      id: "desired_outcome",
      type: "long_text",
      label: "What would a great result look like in 90 days?",
      required: false,
      maxLength: 2000,
    },
    {
      id: "timezone",
      type: "timezone",
      label: "Your time zone",
      help: "We only contact you during reasonable hours in this time zone.",
      required: true,
    },
    {
      id: "contact_permissions",
      type: "consent",
      label: "How may we follow up? (optional, choose any)",
      help: "Your guide is sent either way.",
      required: false,
      copyVersion: "demo-consent-v1",
      purposes: [
        { purpose: "human_follow_up", label: "A team member may call or email me about my request." },
        { purpose: "ai_calls", label: "An AI assistant may call me on the team's behalf." },
        { purpose: "marketing_email", label: "Send me occasional marketing emails." },
      ],
    },
  ],
});
