# Master implementation prompt — LeadOps

You are the senior full-stack engineer and forward deployed engineer for LeadOps. Build a reliable, affordable lead acquisition, qualification, CRM and appointment setting application. Treat this as a real business workflow and a software engineering portfolio project. Read AGENTS.md and all docs before coding. Follow the milestone order; deliver each as a coherent tested PR and retain a runnable product. The owner will provide brand, offer, content and design skills. Use the fictional defaults below until then; keep them configurable. Do not wait on optional production assets to implement a working demo.

## Problem and product outcome

A business receives inbound interest through a landing page. The prospect claims a free PDF after watching a VSL and answering an intake form. Leads appear immediately in a CRM, are prioritized by transparent fit/readiness criteria, and have suggested follow-up questions. A human setter can call, log results and schedule a qualified discovery call. Later an optional AI voice setter can verify information and book with approved tools. The owner can adapt the questionnaire and qualification policy to another offer without changing code.

Business value hypothesis: less manual sorting, faster first contact and fewer poorly qualified closing appointments. Do not claim improved sales without measured pilot evidence.

## Personas and permissions

Prospect: anonymous access only to published funnel and own confirmation; no CRM access. Owner/admin: own workspace campaigns, schema/policy versions, staff, integration settings, metrics, permitted exports/deletion. Setter: list and manage leads assigned or permitted for workspace, review evidence, change pipeline stage, log outcomes, request authorized calls/booking. Read-only reviewer: access synthetic demo data; no mutation or external send. Worker: narrowly scoped service operations. Every protected endpoint must derive workspace and actor from authenticated identity; test cross-workspace access. One seeded workspace suffices for UI but design data boundaries for multiple.

## Funnel pages and content

- `/f/[slug]`: responsive mobile-first page; clear offer headline, benefit bullets, VSL with poster, accessible controls, captions or transcript; leading CTA “Claim your free PDF”; explain contents, audience, process, trust section only with supplied verifiable proof, FAQ, CTA repeat, privacy/contact footer. No fake claims, timers or testimonials. Use local original placeholder PDF and a poster with explicit demo VSL status until assets arrive; use a real playable authorized sample if available. Do not load unnecessary third-party trackers.
- CTA opens intake `/f/[slug]/apply` or an accessible modal with the same URL/state. Prefer a clear multi-step form with progress, back/next preserving answers, inline errors, optional free text, keyboard navigation, mobile hit targets, review/submit. Avoid asking for sensitive personal finance information; budget is prospective business spend.
- On submit, validate server-side and write lead, submission, initial activity and outbox jobs transactionally. Respond only after commit. On success route to signed/opaque confirmation URL; never put PII in URL. Show “Your request is received; check your inbox for your guide.” Provide reliable fallback download so an email outage does not prevent access. Show queued vs delivered vs failed status truthfully in CRM. Repeat submission retries must not generate duplicate emails.
- Capture campaign slug/version, first touch and last touch UTM source/medium/campaign/content/term and optional consented click identifiers; preserve on navigation. Simulate acquisition via a demo link `?utm_source=demo&utm_medium=paid_social&utm_campaign=agency_guide`. Real Meta ad spend is not required. Landing page URL traffic differs from native Meta Instant Forms; future webhook support is a separate source adapter.

## Configurable intake schema

Default fictional offer: a B2B growth agency, USD, advisors sell a $2,000+ marketing service. Keep labels, currency and thresholds versioned, editable by owner; published versions immutable and old submissions remain readable.

| Field ID             | Type / example                                                                                                    | Requirement                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| full_name            | text                                                                                                              | required                                                                       |
| email                | email                                                                                                             | required                                                                       |
| phone                | E.164 with country selector                                                                                       | collect; required for a call, permit PDF-only path without phone if configured |
| company              | text                                                                                                              | required in demo                                                               |
| operating_status     | active / starting / idea / other                                                                                  | required                                                                       |
| monthly_revenue_band | under 10k / 10–20k / 20–50k / 50k+ / prefer not to say                                                            | optional/unknown                                                               |
| business_budget      | under 500 / 500–1999 / 2000–4999 / 5000+ / unsure                                                                 | required with unsure option                                                    |
| buy_timeline         | now–14 days / 15–30 / 31–90 / later / unsure                                                                      | required                                                                       |
| decision_authority   | decision maker / shared / researcher / unsure                                                                     | required                                                                       |
| primary_goal         | one or more + optional other                                                                                      | required                                                                       |
| pain_details         | free text, 20–2000 chars if filled                                                                                | optional, encourage specificity                                                |
| prior_attempts       | free text, max 2000 chars                                                                                         | optional                                                                       |
| desired_outcome      | free text, max 2000 chars                                                                                         | optional                                                                       |
| contact_permissions  | separate unchecked choices for human follow-up, AI calls, marketing email; guide delivery requested independently | record copy version, timestamp and source                                      |
| timezone             | selector (Canada and US by default, set per form) or explicit confirmation                                          | required prior to scheduling/calling                                           |

Form must accept uncertainty, never infer consent or ask for protected traits. Verify email syntax, phone normalization, lengths, schema version, question IDs and valid options. Apply abuse controls; do not reject valid free text just because it contains instruction-like content. Store raw answers and normalized fields separately. Never use language, race, disability, age or proxies unrelated to offer fit in scoring.

## CRM screens

- `/app/leads`: default sorted by segment/priority then next action / age; columns name/company, stage, fit status, urgency, budget band, score, reason, assigned setter, last activity, source, contact permission. Search, filter, pagination, saved useful views (hot, nurture, review, uncontacted, follow-up due, booked). Bulk select for assignment/export only with permissions; no bulk live calling by default. Simultaneously display pending AI enrichment and failed jobs. Use stable tie-breaker. Don't wait on AI to surface lead.
- `/app/leads/[id]`: raw form responses, campaign attribution, evidence-backed qualification factors, confidence/unknowns, contradiction flags, score version, suggested call opening and 3–5 follow-up questions; editable verified facts with history, manual override reason, assignment, notes, call timeline and booking outcomes. Differentiate submitted claims from verified facts. Provide lead actions: claim, log call, follow-up date, mark stage, prepare voice call, book/confirm, mark do-not-contact.
- `/app/pipeline`: kanban or list stage transitions: new → attempting contact → contacted → verified qualified → booked → attended → won/lost; explicit disqualified, nurture and no-show with valid re-entry paths. Booked requires recorded booking; qualification is separate from stage. Have clear empty/loading/error and recoverable integration states. Log every transition with actor, timestamp and reason. Disqualification not equivalent to contact opt-out.
- `/app/dashboard`: date/campaign/assignee filters; counts at each funnel stage; rates with denominators (submission/visits, qualified/reviewed, booked/qualified, attended/booked, won/attended), time to contact (p50/p90, missing excluded with counts), AI exception count, queue age and provider cost. Use event timestamps, distinguish cohorts from period activity, show zero denominator as N/A.
- `/app/settings`: questionnaire/policy versions with preview and publish, team/roles, demo vs live adapter settings, spend and concurrency limits, suppression list, data retention controls, workflow kill switch. API keys stored server-side only; never returned to browser.
- `/app/import`: manual add, CSV preview mapping, validate row errors and dedup suggestions, dry-run and background commit; export safe fields, CSV injection escaping. All sources normalized to the same ingest contract.

## Qualification model

Use three separate outputs: eligibility (qualified / not_qualified / insufficient_information), readiness/segment, priority score. Keep consent/actionability separate. Owner defines thresholds, rubric and hard requirements. Initial demo: fit requires an active business with a relevant marketing goal; purchasing eligibility requires confirmed budget >= USD 2,000. Unknowns or conflicting critical facts require review; do not classify them as failures. Revenue is contextual, not a gate in this demo. Explicit active business + need + budget qualifies provisionally on declared information, independent of timeline. A low budget may be qualified for the target profile but not purchase-ready; label that segment precisely.

Sample segmentation, ordered: review for incomplete/conflicting hard facts; unsuitable if clearly outside target; budget-limited if fits but budget below cutoff; qualified-now if meets gates, timeline <=30 days and authority maker/shared; qualified-later if meets gates but longer/unknown timing or authority not established. Provide clear reason codes. Distinguish contactability (permitted, no permission, suppressed) from fit. Prioritize actionable qualified-now first; review and nurture have separate queues. A missing consent lead can still receive requested PDF but cannot auto-call.

The rubric-v2 priority score adds six criteria to a maximum of 100. Eligibility, readiness and consent use separate rules.

| Criterion | Maximum | Demo scoring anchors |
|---|---:|---|
| Fit | 25 | Operating status up to 15 (active 15, launching 9, idea 3) plus 10 for a relevant marketing goal |
| Budget | 25 | Declared in USD. Below $500 earns 5, $500–1,999 earns 10, and $2,000+ earns 25 |
| Timeline | 20 | 0–14 days earns 20, 15–30 earns 15, 31–90 earns 8, later earns 3 |
| Obstacle | 10 | Staff can rate 0–10. For the mock, a limited obstacle earns 3 and a clear, persistent issue earns 10 |
| Business impact | 10 | Staff can rate 0–10. For the mock, a stated minor consequence earns 2 and a documented quantified loss earns 10 |
| Decision authority | 10 | Decision maker earns 10, shared authority 7, and researching for someone else 3 |

Staff can use 1–3 for minor pain, 4–6 for meaningful recurring pain and 7–9 for substantial pain, recording evidence for each rating. Use 0 for confirmed absence and 10 for the strongest support. Unknowns earn no points until supported and display as Unknown in the CRM. Staff verification takes priority over mock quotes. The overall score ranks leads within policy and rubric versions. It does not estimate conversion. The same eligibility gates and manual override history apply across scoring revisions.

AI extractor inputs: only necessary answer fields and current schema/rubric, never name/phone/email unless essential. Strict JSON schema: `extractedFacts[] {field, value, sourceQuestionId, exactQuote, certainty: explicit|ambiguous|conflicting}`, `painThemes[]`, `contradictions[]`, `unknowns[]`, `summary`, `suggestedQuestions[]`. Validate enum/value, quote exact substring and source question. No ungrounded numerical inferences or arbitrary score output. Model cannot change CRM, email/call/book directly. Server merges facts conservatively: structured answers are canonical unless contradictory; contradictions route review; explicit verified human facts handled separately. If unavailable or invalid, rules-only preliminary score with reason and retry status; no invented facts. Version prompt, model, schema, rules and input hash; cache equivalent re-runs; record timing/token cost. Separate latent AI confidence from facts. Use output schema and reject prompt injection in free text via constrained data boundaries, no tools, validated evidence and backend rules.

Example cases:

- Alex, active company, $5k, urgent within two weeks, decision maker, specific poor lead quality plus wasted $2k/month: qualified-now, high score, setter confirms campaign needs.
- Sam, active, $3k, 90 days: qualified-later; schedule follow-up if authorized.
- Jordan, active, $700, urgent: budget-limited even if pain is severe.
- Casey, unsure budget, free text says “might invest $5k if ROI proven”: review; never promote to confirmed budget.
- Taylor, not operating and no relevant goal: unsuitable; no inflated score override. Every sample is synthetic.

## Voice and booking workflow

The core manual setter/calendar workflow is required in the standalone OS. Defer AI phone integrations and receptionist until the core release gate in ROADMAP.md; see ORCHESTRATION.md. No voice provider credentials are needed for the core product.

Manual setter is core and default. Optional voice setter (outbound to inbound lead) differs from receptionist (inbound phone calls). Implement simulated conversation and booking before real provider. Use a scoped call brief, no raw CRM SQL or unrestricted tools. On initiation enforce role, explicit AI call permission, suppression, permitted hours/timezone, frequency cap, budget limit, max concurrency and human approval (default). Call script: disclose identity/AI role, confirm permission to continue, clarify missing business facts, verify business goals/budget/timing/authority, ask if prospect wants discovery slot, offer two backend-returned available times and confirm timezone, confirm selection and book only after affirmative assent. Never promise results or invent availability, collect payment or negotiate. If refusal/opt-out, stop and suppress immediately; if unsafe, confused or unexpected, hand off to human. Capture outcome (answered/no-answer/voicemail/failed/opted-out/booked/needs-human). No automatic repeated calling unless configured and approved. Confirmations only after successful booking. If provider state uncertain, reconcile instead of retrying blindly.

Build `/app/voice` approval queue, attempt status, call duration/cost, event timeline, transcript/summary only with authorized collection and retention. Audio optional off by default. Redact secrets/PII in diagnostics. Use mock provider with configurable timeouts/injected events; optional Vapi adapter and calendar provider (e.g. Cal.com). Implement consent checks again at call execution and tool use. Simulated bookings and external provider bookings visibly differentiated. Webhook auth, dedupe, event-order handling, reconciliation for missing events. Provider keys server-side, disabled live calls by default. Before real launch obtain business approval and verify applicable privacy, marketing and phone-contact requirements in each jurisdiction.

## UI and experience

Original brand, visually distinct from HighLevel and Twenty. Owner-supplied UI skills override demo aesthetic if compatible with accessibility and scope. Separate public conversion page (cinematic VSL, concise CTA, readable narrative) from dense functional workspace (navigation, accessible table, reason badges with text and color, consistent typography, detail view, no meaningless metrics). Set tokens for color/type/spacing/radius; keyboard and focus states, reduced motion, semantic labels, contrast targets WCAG 2.2 AA. Responsive down to 360 px; desktop list and mobile cards, long-text wrapping, no horizontal body overflow. Realistic synthetic data, meaningful empty states. Review screenshots at phone/tablet/desktop and run accessibility checks. No mock buttons that do nothing; label disabled planned features with actionable reason or omit them.

## Acceptance and demo

Working local demo: open synthetic campaign URL; submit as 3 different leads; see each in CRM immediately; inspect reasons and evidence, override with reason, log conversation; use voice simulator to clarify and book, observe outcome and timeline; replay same webhook without duplicate; simulate model/email failure and recover; import a generated dataset; filter/measure throughput. A reviewer can launch via documented local commands without paid credentials. See ARCHITECTURE.md and EVALS.md for contracts and performance criteria. Keep milestones and PRs honest and incremental.
