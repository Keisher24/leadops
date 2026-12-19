# Roadmap and PR sequence

Make each PR independently reviewable with real implementation and checks; do not fabricate PR activity. At each milestone update STATUS.md and evidence. Actual delivery depends on environment, assets and approvals. Start with free local development.

| Milestone / suggested PR | Scope and exit gate |
|---|---|
| M0 `docs: define LeadOps product and architecture` | initial repository spec and research, no claims of implementation |
| M1 `chore: bootstrap local development and CI` | TypeScript workspace, web/worker, Compose Postgres, migrations, seed, mock contracts, auth foundation, CI and reproducible quickstart; build/test pass |
| M2 `feat: capture funnel leads reliably` | original responsive landing page, VSL slot, actual sample PDF, questionnaire, attribution, durable submission/outbox, guide mock delivery/receipt, dedupe, E2E |
| M3 `feat: manage and rank leads in CRM` | real data list/detail/pipeline/manual add/import, permissions, deterministic policy, history and override; real DB tests and UI screenshots |
| M4 `feat: enrich free-text answers and evaluate qualification` | extractor schema, evidence and guardrails, versioned prompts, retry fallback, labelled eval set, comparative report; target gates or documented limitations |
| M5 `feat: support setter follow-up and appointment booking` | tasks, dispositions, availability/reservation simulator, confirmation outbox, booking concurrency and timezone tests; optional email/calendar adapters disabled by default |
| M6 `feat: finish core OS analytics and verify performance` | Meta webhook fixture adapter and optional credentials, campaign attribution/analytics, background CSV, load scenarios and recorded results, alerts/runbook; core OS independently demoable |
| M7 `feat: add controlled AI voice setter` | optional after core OS release gate; call center UI, simulator, approval/consent, scoped tools, verified provider events/reconciler, evals; live adapter disabled |
| M8 `feat: add inbound AI receptionist` | optional after core OS release gate; inbound simulator, FAQ knowledge base, lead create/match, human transfer, shared booking and transcript history; live adapter disabled |
| M9 `docs: publish reproducible portfolio demo` | clean installation test, demo video/screens, system diagram, truthful eval/load results and known limitations, owner review, deployment decision and optional pilot; can ship after M6 without optional voice modules |

Break large milestones into smaller feature PRs when logical. Pull request template: problem, resulting behavior, screenshots/demo, tests and actual results, migrations/compatibility, risks, how to reproduce, related issue. Never invent an issue number or claim a human reviewed it.

## Owner input checklist

Funnel: audience, real offer, 1-sentence promise, brand assets, licensed VSL/video captions, original PDF, approved claims/reviews, privacy notice, CTA. Business policy: budget currency/minimum, qualifying operating status/industry, urgency and authority definitions, lead assignment, contact and suppression preferences, human escalation, call hours/frequency caps, booking availability, disposition definitions. Integration: chosen email, AI, calendar, voice and Meta credentials only after local simulator; provider cost cap, test numbers, domain, hosting, frontend design skills. Agent should use fictional defaults while waiting; do not fabricate owner endorsements or use live accounts.

## Portfolio story

Show a 3–5 minute real demo: first campaign acquisition, contrasting leads, raw evidence vs score, exception/recovery, booking with mock voice, dashboard, CI and eval/load report. Explain why deterministic qualification + constrained AI beats a single black-box score; why asynchronous transactions and idempotency matter; and how a new customer can change policy without a code fork. Include actual personal contributions and review decisions accurately, with GitHub links. Target evidence for SWE (types, schema, APIs, tests, CI, perf, auth) and FDE (customer discovery, policy modeling, integrations, reliability, adoption and pilot measurement).
