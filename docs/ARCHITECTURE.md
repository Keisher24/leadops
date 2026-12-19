# Architecture and integration contracts

## Proposed low-cost stack

Use TypeScript end to end: pnpm workspace, Next.js/React web and server routes, PostgreSQL, Prisma or Drizzle (choose one, document decision), Zod validation, a separate Node worker with a PostgreSQL-backed job queue (e.g. pg-boss, verify current API) and transactional outbox. Avoid Redis and independent microservices until measured need. Docker Compose for local DB/worker, SMTP capture or local outbox UI, Playwright, Vitest, k6. Use established session/auth library (choose supported version after checking docs); no custom crypto/password implementation. Pin versions and lockfile. Docker containers portable to low-cost hosting; choose hosting only after estimating web + always-on worker + DB costs. A free hosted frontend alone does not run a reliable worker. No subscriptions required for local mock mode, no actual ad spend. In production estimate AI tokens, call minutes, email volume, DB, worker and observability independently; verify provider pricing before choosing. No assumption that a coding subscription grants production API credits.

```mermaid
flowchart TD
  A["Campaign page / source adapter"] --> B["Validated intake API"]
  B --> C["Postgres: leads + outbox"]
  C --> D["CRM and setter queue"]
  C --> E["Background worker"]
  E --> F["AI extractor / rules"]
  E --> G["Email / voice / calendar adapters"]
  F --> C
  G --> H["Verified callback / reconciliation"]
  H --> B
```

## Suggested repository layout

```
apps/web/              # pages, auth, HTTP routes, UI
apps/worker/           # outbox dispatcher, job handlers, reconciler
packages/domain/       # types, pure qualification rules, stage transitions
packages/db/           # schema, migrations, repository methods, seed
packages/integrations/ # AI, voice, calendar, mail, Meta contracts + mocks
packages/config/       # validated env and feature flags
packages/ui/           # reusable original components
fixtures/              # fictional leads, labelled eval sets, webhook fixtures
scripts/               # seed, migrate, load and reproducible eval wrappers
tests/e2e/             # full journeys
load/                  # k6 scenarios and recorded setup/results
docs/                  # spec, ADRs, runbook, results
.github/workflows/     # lint, typecheck, unit/integration/E2E, build
```

## Data model (conceptual)

Workspace, User, Membership(workspace, user, role); Campaign(workspace, slug, published version refs); FormVersion(immutable question schema); PolicyVersion(immutable requirements, thresholds, rubric); Contact(workspace, normalized email/phone, identity conflict flag); Lead(workspace, contact, campaign, stage, owner, latest qualification ref, next_action_at, created_at, optimistic version); Submission(lead, form version, source, external id/idempotency key, answers, attribution, timestamp); ConsentEvent(contact, separate purpose/channel, grant/revoke, timestamp, copy version, origin); QualificationRun(lead, submission, policy version, extraction prompt/model version, input hash, score, eligibility, segment, reasons, evidence, status, cost); VerifiedFact(lead, field/value, actor, evidence); Override(lead, prior/new disposition, reason, actor, active flag); Activity(lead, event type, actor, timestamp, safe details); Task(lead, due, status, owner); CallAttempt(lead, provider id, status, approval, dedupe key, cost, timestamp); Booking(lead, slot, provider ID, confirmed status, idempotency key); Delivery(lead, artifact, channel, provider ID, status); Outbox(event id, payload reference, type, attempts, next_attempt_at, state); InboundEvent(provider, external event id, hash, received, processing state); AuditEvent(workspace, actor, action, target, timestamp, correlation ID).

Workspace-scoped foreign keys and unique constraints; normalized email/phone indexes; never merge conflicting identities automatically. Preserve existing contact/lead and attach separate legitimate submissions per campaign policy. Repeated network retry with same idempotency key and same payload returns original receipt; same key different payload returns 409. Different keys same exact source event dedupe by source ID. Repeat genuine submissions recorded separately, avoid repeat lead-magnet send within configured window. Index workspace + stage/segment + score + created_at + id, workspace + next_action_at, outbox status/time; cursor pagination, bounded query sizes, avoid N+1. Unique provider booking/call IDs and reservation constraint. Keep raw PII private, encrypted transport/storage with supported platform protections; store only necessary fields and establish retention/deletion behavior for source data and derived facts, cache, backups and integration copies. Never put raw free text or PII in metrics/log tags.

## HTTP surface (versioned)

| Route                                                             | Contract                                                                                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET /api/v1/funnels/:slug                                         | published questions/branding, no private config                                                                                                         |
| POST /api/v1/funnels/:slug/submissions                            | idempotency key, schema version, answers, attribution, consent; 201 receipt with opaque confirmation token; 400/422 validation, 409 conflict, 429 abuse |
| GET /api/v1/receipts/:token                                       | safe requested-guide status only; token expiry and scope                                                                                                |
| GET /api/v1/leads                                                 | auth; cursor, filters, search; stable order                                                                                                             |
| POST /api/v1/leads                                                | auth; manual ingest through same validation                                                                                                             |
| GET/PATCH /api/v1/leads/:id                                       | auth/ownership; revision check, reject unauthorized fields                                                                                              |
| POST /api/v1/leads/:id/{notes,stage,override,requalify,follow-up} | scoped command, audit event, transactional state changes                                                                                                |
| POST /api/v1/imports                                              | authenticated validated CSV, asynchronous job; progress and row errors                                                                                  |
| POST /api/v1/leads/:id/call-requests                              | approved/sandbox request; 202 job + status                                                                                                              |
| POST /api/v1/call-requests/:id/approve                            | role, consent, suppression and budget checks, idempotent                                                                                                |
| GET /api/v1/availability                                          | scoped scheduling and timezone                                                                                                                          |
| POST /api/v1/bookings                                             | consented lead & selected valid slot, atomic reservation, provider reconciliation                                                                       |
| POST /api/v1/webhooks/{meta,voice,email,calendar}                 | provider-specific auth, persist/dedupe, fast ACK, async processing                                                                                      |
| GET /healthz, /readyz                                             | liveness and DB/worker readiness without secrets                                                                                                        |

Document OpenAPI or equivalent typed contracts/error codes. Validate all input at boundaries. Authenticate staff sessions and protect mutations from CSRF; limit anonymous input size, request rate and abuse; protect imports from malformed CSV/formula injection; encode/escape rendered user text; avoid raw HTML. Authorization on all resource access including exports and jobs. Use secrets manager/env, .env.example placeholders, no keys in logs. Limit provider outbound endpoints (no arbitrary user-specified URLs). Audit changes to permissions, policies, overrides and external actions.

## Async reliability

Ingest transaction creates records and outbox event(s); dispatcher/workers atomically claim jobs with lease/recovery (or equivalent library). Separate queues for AI, email, voice and imports; handle at-least-once delivery using idempotent handlers, exponential backoff with jitter for retryable failures; bounded attempts and dead letter/review queue. Do not retry permanent auth/validation errors blindly. Handle uncertain external outcomes differently: provider idempotency key where supported, otherwise reconcile or mark needs-review; never duplicate a call or booking simply because HTTP timed out. Never hold DB transaction during API calls. Version input when scheduling so stale AI results cannot overwrite later verified data. Record provider status, timings, costs and correlation IDs. Worker concurrency and provider quotas bounded; backpressure, queue age alerts, retry/replay authorized. Keep separate readiness and liveness; deploy worker independently and horizontally scale only after bottleneck analysis. DB backups and tested restore, forward-safe migrations and rollback procedure.

## Adapter contracts

Define TypeScript ports and shared contract tests: `LeadSource.normalize(raw)`, `Extractor.extract(input)`, `Mail.sendGuide(request)`, `Voice.startCall(request)`, `Voice.getCall(id)`, `Calendar.listSlots(range, tz)`, `Calendar.reserveOrBook(request)`, `Calendar.getBooking(id)`. All carry explicit workspace/action scope, idempotency key, timeout and standardized success/retryable/permanent/unknown outcome. Use deterministic mocks with fixture scenarios; contract-test real adapters using documented sandbox fixtures. Feature flags and credentials server-side; local defaults all mocks. Production activation separate from implementing code.

- Email: local outbox/SMTP capture first; provider adapter after verified domain and permission. PDF delivered by attachment or scoped link; differentiate actual delivery and queued status. Suppress marketing unless allowed. Failed guide delivery visible and retryable. No production emails in CI.
- Voice: Vapi candidate; outbound API and authenticated callbacks per current docs. Start a call only after policy/permission/approval recheck. Pass minimal scoped brief. Backend tools `getLeadContext` (only current lead), `recordVerifiedAnswer`, `listAvailability`, `bookConfirmedSlot`, `requestHumanHandoff`, `recordOptOut`. Tool credentials scoped to one call, validate request and user-confirmed slot, no arbitrary agent operations. Capture call status and end report; reconcile missing/late events; simulator only in CI. No real calls by default.
- Calendar: simulated local slots first; later Cal.com API or calendar service. Atomic local reservation + compare-and-confirm provider availability; prevent double booking under concurrent requests; retry conflict by offering fresh slots. Store UTC timestamps and IANA timezone, handle daylight saving, booking IDs, cancellation/rescheduling and verified webhooks. Do not show successful booking before confirmed provider result.
- Meta: website destination uses UTM/campaign tracking; native Instant Form leadgen webhook is optional separate adapter. Validate subscription challenge and event signature per official Meta docs; map approved page/form to workspace; retrieve lead by external ID with least-scope token, preserve version/source, dedupe repeated and out-of-order events. No actual ad account or credentials needed for fixture tests. Optional conversion feedback later only after approved data-sharing and policy. Never mix web and native form conversion metrics blindly.

## Operational and cost controls

Configurable maximum input/output tokens, timeout, retries, daily spend cap, max call duration, call concurrency and overall kill switch; atomic spend reservation before costly actions, reconcile actual cost and release unused reservation. Rules-only scoring always available when caps reached. Track unit costs per enriched lead and minute/call, local synthetic versus real rates separate. Do not advertise unlimited throughput. Load tests target ingestion independently from external services. Queue capacity is constrained by provider quota and actual measured throughput. For 10,000 leads at 60/min enrichment quota, minimum processing time ~167 minutes even with zero overhead; surface backlog, forecast completion and scale only within caps.
