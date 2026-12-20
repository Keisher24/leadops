# Quality, evaluation and load test plan

All figures below are proposed release criteria, not measured results. Record actual results in docs/results with commit SHA, machine specs, dependency/model/provider versions, test data seed, date and exact command. Never hide failed or flaky checks.

## Test matrix

| Layer                | Required checks                                                                                                                                                                                                         |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                 | every qualification segment, hard gates, boundary + unknown values, score range and monotonicity where appropriate, stage transitions, consent revocation, priority ordering, timezone/daylight saving, adapter errors  |
| Database integration | real Postgres migrations/rollback strategy, transactional outbox, duplicate/replay and race conditions, competing bookings, workspace isolation, stale result / optimistic lock, worker crash and lease recovery        |
| API contracts        | malformed/oversize bodies, idempotency mismatch, auth/role and object-level denial, invalid cursor, invalid signature, replay, rate limiting, safe error payloads, export injection                                     |
| E2E                  | mobile funnel → questionnaire → thanks/PDF → CRM ranking, manual/CSV ingest, setter review/override, booking, no-answer/opt-out, retry, provider disabled, no PII in URL or UI for other workspace, keyboard navigation |
| Provider             | deterministic mock fixtures; timeout, quota, 5xx, malformed AI output, duplicate/out-of-order/missing webhook, booking conflict, call approval race, opt-out during queued call, ambiguous outcome and reconciliation   |
| Security             | prompt injection treated as data, fake evidence citations, unauthorized tool calls, SSRF-shaped URLs, tenant isolation, XSS free text, CSRF, secrets scan; zero unauthorized calls/bookings/emails in test suite        |
| UI                   | responsive 360/768/1440, keyboard/focus/contrast, accessible labels, zero critical automated axe issues on core paths; inspect screenshots and test manual navigation                                                   |

CI uses isolated real database service and mock providers, fixed seed, no live credentials. Fail on lint/type/build or test errors. Suggested scripts: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm eval:rules`, `pnpm eval:ai --provider mock`, `pnpm build`, `pnpm benchmark:ingest`. Make actual scripts as part of milestones; document exact command names.

## AI evaluation design

Create >=150 fictional labelled scenarios as JSONL; distinguish rules tests vs real model evals. Include obvious qualified, later, budget-limited, unsuitable, uncertain and contradictory cases; span spelling errors, vague text, multilingual answers if supported, prompt injection, misleading currency, negation, irrelevant pain, unusual punctuation. Build 100 development cases and >=50 held-out cases with frozen policy; avoid using held-out answers in prompt tuning. Human labels from the owner or second reviewer for ambiguous cases, resolve discrepancies and document rubric. If not independently reviewed, disclose label limitation. Store expected normalized facts, exact supporting quotes, segment, eligibility, unknowns, prohibited inferences and expected follow-up topics. No actual customer records in public repo. Keep eval prompts and result artifacts versioned. Run deterministic rules baseline; evaluate actual configured model separately only when credentials and cost authorized. Mock eval proves wiring, not model intelligence. Compare rules-only baseline and model-assisted results on same held-out set, report confusion matrix per class, eligibility accuracy, macro F1, precision/recall for qualified-now, evidence grounding rate, critical false positives, malformed-output rate, abstention and cost/latency. Show numerator/denominator and class support. Compare repeated runs for non-determinism.

Target: 100% golden rules checks; >=90% held-out segment agreement, macro F1 >=0.85 and >=95% precision for qualified-now (report confidence/sample size), 100% exact quote validity after validation, no violations of hard rules or fabricated confirmed facts in accepted output. If fail, do not enable autonomous routing; refine rubric or require human review. A qualified lead can still lack purchase readiness or phone consent. Evaluate prioritization with pairwise ordering tests and optional rank correlation against human-ranked batches. Call brief separately judged by owner for groundedness, actionable questions and no unsupported claims.

Voice scenario suite: >=30 synthetic scripts (busy, no answer, objection, unclear budget, consent denial/revocation, unsupported request, wrong number, booking conflict, duplicate tool call, malicious instruction, late webhook). Verify no booking without explicit agreement and live availability, no call without authorization, opt-out honored before subsequent actions, no fake confirmations, all normal eligible mock outcomes recorded. Live voice pilot only with approved test numbers and budget, then assess speech latency, interruptions, transcription quality, cost and outcome accuracy; simulation is not evidence of real phone quality.

## Scale scenarios

Seed 10,000 and then 100,000 synthetic leads across multiple workspaces/campaigns, realistic stages and activity sizes, no paid API calls. Use k6 or equivalent. Report host CPU/RAM, database indexes, worker concurrency, payload size, RPS, p50/p95/p99, failure ratio, queue lag/drain time, CPU/RAM/db connections, and exact script. Separate cold and warm runs. Suggested targets on documented reference environment:

1. Ingestion: 10,000 submissions at 20/s sustained (~8m20s) plus 50/s burst for 30s; p95 API response <500 ms and <1% unexpected HTTP errors, zero lost accepted leads, exactly one lead/submission per idempotency key. Rate-limit expected abuse separately from valid load.
2. Concurrent replay: 100 identical submissions and provider events concurrently; one accepted effect per idempotency key and no duplicate guide/call/booking. Reconcile accepted unique ids with database records. Include idempotency conflict.
3. CRM: 100,000 records, 20 concurrent simulated setters; prioritized paginated list p95 <500 ms server latency, correct filter counts, stable ordering and no unbounded query; inspect explain plan for hot queries.
4. Worker: 10,000 queued jobs with configurable 100 ms mock provider latency; verify drain rate, memory bound, retries, dead-letter queue, recovery after kill/restart. Measure real provider scenario separately at documented quotas; do not extrapolate mock to live throughput.
5. Failure soak: inject 429/500, unavailable AI and database restart; accepted events survive, CRM displays pending/failure, recovery drains backlog without duplicates. No external side effects.

Tune obvious bottlenecks using query plans/concurrency and retest. Treat thresholds as reference goals, report any miss. Do not claim “supports thousands” solely because database seed succeeds.

## Business pilot

With permission and consent use a small pilot or synthetic timed study with multiple setters. Compare manual vs assisted sorting for same labelled cohort in randomized order. Measure median time to triage, agreement, correction rate, first contact delay, booked/qualified and attended/booked; include cohort size, denominators and limitations, avoid causal claims from uncontrolled comparisons. Publish anonymized aggregate results only.
