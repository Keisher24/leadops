# LeadOps — AI lead qualification and appointment setting

A portfolio project that turns an ad click into a traceable, qualified sales opportunity. The initial demo needs no real ads, API credentials, phone calls or paid infrastructure.

**Status: specification only.** No application, deployment, benchmarks or integrations have been implemented yet. See [STATUS.md](STATUS.md).

## User journeys

- Prospect: campaign landing page → video sales letter (VSL) → free guide CTA → questionnaire → confirmation → receives the guide.
- Setter: ranked CRM queue → evidence-backed qualification brief → follow-up → booking → outcome.
- Owner: configure qualification criteria, track conversion by campaign, and review automation failures and overrides.
- Optional AI voice setter (after core OS): with eligible lead and human approval, call, verify missing details, offer a real calendar slot, book once, log outcome.

- Optional AI voice receptionist: answer incoming calls, consult approved business information, capture/qualify leads, book appointments and hand off to staff. Both voice modules share the same CRM and calendar, with separate permissions and scripts.

## Start here

1. Read [AGENTS.md](AGENTS.md) (also used by Claude via [CLAUDE.md](CLAUDE.md)).
2. Read the [master build specification](docs/BUILD.md), [architecture and contracts](docs/ARCHITECTURE.md), [evaluation plan](docs/EVALS.md), [roadmap](docs/ROADMAP.md), and [phasing and orchestration](docs/ORCHESTRATION.md).
3. Start the first incomplete milestone in [STATUS.md](STATUS.md). Run tests and record evidence before each PR.

## Product decisions

A focused funnel-to-CRM application, not a general-purpose CRM clone. The demo offer is a fictional B2B marketing agency; all sample content, contacts, scores and performance data are synthetic. Business-specific assets and qualification policy will be provided later. Design inspiration is documented in [research](docs/RESEARCH.md).

The system separates qualification, priority, pipeline stage and communication permission. Structured rules apply the business policy; AI interprets free text and produces cited evidence, uncertainty and suggested questions. A lower budget or urgency is a reason for review/nurture when appropriate, not license to invent information.

Local runs use mock adapters by default. Any real provider calls require explicit configuration and authorization. Do not include customer PII, secrets or fabricated metrics in a public repository.
