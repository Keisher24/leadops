# Core-first orchestration and optional voice modules

## Release gate

Implement M1–M6 first: a reliable, standalone sales OS including funnel capture, lead magnet delivery, CRM, deterministic and optional AI text qualification, manual setter tasks, simulated calendar booking, analytics, imports and scale checks. No paid voice provider or external workflow service is needed. The portfolio demo may ship at this point. Only after the core is verified should work begin on M7 and M8.

## Runtime orchestration

Use the PostgreSQL-backed worker and transactional outbox described in ARCHITECTURE.md. An accepted submission creates the CRM lead and durable events. Independent workers handle PDF delivery, qualification, assignment and notifications; the CRM works even when AI is unavailable. A versioned backend policy controls transitions, retries, consent, assignment, booking and spending. AI interprets text and drafts questions with evidence; it cannot change policy or autonomously access unrelated leads. Use explicit job and event schemas, idempotent consumers, retry limits, dead letters, correlation IDs and audit history. No need for LangChain, multi-agent reasoning, or a separate autonomous planning agent for the core workflow.

## Development orchestration via Orca

Use one lead coding agent on M1, then separate worktrees for independent features only after shared contracts are agreed. Suggested responsibilities: frontend, backend, evaluation/integration, reviewer. Each worktree branches from the latest verified base; shared schemas/migrations have one owner at a time. Keep PRs scoped and tested; merge dependencies first and rebase or merge normally. Maintain STATUS.md and actual evidence, never manufacture PR activity. Owner reviews and authorizes merges. A coding agent can propose a dependency-aware work plan but need not run an autonomous agent fleet.

## Shared voice infrastructure, separate roles

- Outbound setter: contacts consented inbound leads only, verifies business qualification facts, offers confirmed calendar availability, books on assent, records outcomes and handles opt-out. Default human approval per call.
- Inbound receptionist: answers incoming business calls, identifies intent (FAQ, new inquiry, booking, existing customer, urgent human assistance), answers only from an approved versioned knowledge base; if unsure, hand off. Match existing contact carefully or create new contact/lead through the same intake contract. Collect minimum necessary facts and separate permissions for future follow-up. Avoid revealing another person's information based only on caller ID. Offer confirmed calendar availability, book on assent, hand off on request or uncertainty, record structured call outcome. Do not make unsupported promises; no payment collection or high-stakes advice.
- Shared voice adapter, call records, calendar tools, contact suppression, scoped credentials, observability, webhooks and spend caps. Separate prompts, permissions, phone-routing configuration, call direction and role-specific tool allowlists. Incoming calls use a verified business number-to-workspace mapping. Outgoing calls enforce workspace policy and explicit permission. All external providers default disabled.
- Simulators use synthetic scenarios with configurable failures, duplicate events, late callbacks, ambiguous matches, consent refusal, unknown questions, booking conflicts and handoff. Use mock calls and bookings in CI. Validate no unauthorized outbound calls, no double booking, no cross-workspace data exposure, no unsupported factual answer presented as verified. Actual phone pilots need approved test numbers, verified provider configuration and spend limits.

## Cost and scope

Model/API billing is separate from coding agent subscriptions; estimate real usage from provider pricing at implementation. Track billable minutes, token usage and cost per call; reserve budget before initiating charges; cap concurrency, duration and retries. Core local development uses mock providers and synthetic data without voice fees. Avoid spending money to run ads or phone calls while developing. The optional live provider must be activated deliberately by the owner.
