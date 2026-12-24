# Implementation status

As of 2026-12-24, M2 merged through [PR #2](https://github.com/Keisher24/leadops/pull/2) at ceeea73. M3 merged at ac36f71 and main CI passed in run 50884684146. M4 merged at c59fd80 and main CI passed in run 50898068087. M5 merged at 1b91d77 and main CI passed in run 50978674405. M6 merged at dd1389f and main CI passed in run 51169004943. M9 merged at 5d7278b and main CI passed in run 51219852620. Lead time zones merged at 129094e ([PR #8](https://github.com/Keisher24/leadops/pull/8)) and main CI passed in run 51628783181. The landing page video merged at 680933a ([PR #9](https://github.com/Keisher24/leadops/pull/9)) and main CI passed in run 51634302045. Recording contact permission merged at 93160e4 ([PR #10](https://github.com/Keisher24/leadops/pull/10)) and main CI passed in run 51636317722.

| Milestone | State | Evidence |
|---|---|---|
| M0 — product specification | Complete | README and docs in repository |
| M1 — repository foundation | Merged (`87fbc8c`) | [PR #1](https://github.com/Keisher24/leadops/pull/1); [docs/results/M1.md](docs/results/M1.md); [ADR 0001](docs/adr/0001-foundation-stack.md) |
| M2 — public funnel and durable ingestion | Merged (ceeea73) | Branch `feat/m2-funnel-capture`, [PR #2](https://github.com/Keisher24/leadops/pull/2); [docs/results/M2.md](docs/results/M2.md); [ADR 0002](docs/adr/0002-funnel-ingestion-and-receipts.md) |
| M3 — CRM and manual qualification | [PR #3](https://github.com/Keisher24/leadops/pull/3) merged (ac36f71) | [M3 checks](docs/results/M3.md) · [ADR](docs/adr/0003-crm.md) |
| M4 — AI extraction, ranking and evaluations | [PR #4](https://github.com/Keisher24/leadops/pull/4) merged (c59fd80) | [Results](docs/results/M4.md) · [ADR](docs/adr/0004-enrichment.md) |
| M5 — communications and booking | [PR #5](https://github.com/Keisher24/leadops/pull/5) merged (1b91d77) | [Results](docs/results/M5.md) · [ADR](docs/adr/0005-booking.md) |
| M6 — Meta integration fixtures, analytics and core scale verification | [PR #6](https://github.com/Keisher24/leadops/pull/6) merged (dd1389f) | [Results](docs/results/M6.md) · [ADR](docs/adr/0006-core-operations.md) · [Runbook](docs/RUNBOOK.md) |
| M7 — optional voice setter simulator and adapter | Step 1 (rules and simulator) on `feat/m7-voice-setter` | [Results](docs/results/M7.md) · [ADR](docs/adr/0010-ai-calls.md) |
| M8 — optional voice receptionist simulator and adapter | Optional, not started | — |
| M9 — portfolio delivery and pilot | [PR #7](https://github.com/Keisher24/leadops/pull/7) merged (5d7278b). Pilot not started | [Results](docs/results/M9.md) · [Demo script](docs/DEMO.md) · [ADR](docs/adr/0007-portfolio-demo.md) · [Form choices](docs/adr/0008-form-choices.md) |

## M2 — completed tasks

- **Public funnel (`/f/[slug]`):** an original, responsive landing page:
  - Offer, contents, audience, how it works, FAQ and privacy footer.
  - A sales video with captions and a full transcript (a labelled empty slot until 2026-12-24).
  - No fake claims, testimonials, timers or third-party trackers.
- **Questionnaire (`/f/[slug]/apply`):** a multi-step form generated from the published form version.
  - Progress indicator, inline validation from the shared domain validator, and focus moved to each step heading.
  - Draft persisted in `sessionStorage`, with an idempotency key per session.
  - A review step with edit links.
  - E.164 phone input with a country selector, a time zone selector (detected, but shown for confirmation) and separate, unticked consent checkboxes.
  - A honeypot field.
- **Attribution:** first and last touch UTM parameters plus the landing path, stored per campaign in `localStorage` and sent with the submission. Click identifiers are not collected.
- **Durable ingestion (`POST /api/v1/funnels/:slug/submissions`):**
  - Server-side validation, then one transaction writing the contact, lead, immutable submission, consent events, activity, delivery and outbox job. The response is sent after commit.
  - Status codes: 201 new receipt, 200 idempotent replay, 409 key conflict or form version changed, 422 field errors, 400, 403 (cross-origin), 413, 415 and 429.
  - Advisory locks make replays and the guide resend window race-free.
  - Identity conflicts are flagged, never merged.
- **Receipts:** stateless signed tokens (`RECEIPT_SIGNING_SECRET`).
  - `/f/[slug]/thanks?r=<token>` shows "Your request is received; check your inbox for your guide." with live, truthful status and no PII in the URL.
  - `GET /api/v1/receipts/:token` returns safe fields only.
  - `GET /g/:token` downloads the guide as a fallback, serving it from outside `public/`.
- **Guide delivery:** the worker's `guide.deliver` job runs through the Mail port (mock adapter).
  - Idempotent, with conditional transitions.
  - Outcomes: accepted (flagged simulated), failed, needs_review (an uncertain outcome is never resent) and retry with backoff.
  - Resends within `GUIDE_RESEND_WINDOW_HOURS` are skipped.
- **CRM visibility:** a "Recent submissions" card on the overview shows staff-accurate delivery status, error code, a simulated flag and identity conflicts. Owners and setters get a Resend action (`POST /api/v1/deliveries/:id/retry`, audited); reviewers are denied. On phones the card renders as a list of cards.
- **Lead magnet:** an original five-page demo PDF, generated reproducibly by `apps/web/scripts/generate-demo-guide.mjs`.
- **Database:** migration `0003_delivery.sql` adds the `delivery` table with composite workspace foreign keys, plus `submission_ws_id_uq`. Seeded leads get simulated delivery rows.

## M2 — test evidence (local, 2026-12-19; details in docs/results/M2.md)

- `pnpm lint`, `pnpm typecheck` and `pnpm build`: pass.
- `pnpm test`: 109 passed.
- `pnpm test:integration`: 67 passed (3 consecutive runs).
- `pnpm test:e2e`: 33 passed, with zero serious or critical axe violations on the funnel pages at 360, 768 and 1440 px.

CI results: see the PR checks.

## M2 — known limitations

- **Rate limiting:** in memory, per process, keyed on `X-Forwarded-For`. It adds abuse friction but is not a security boundary.
- **Mock mail:** its idempotency ledger is in memory (see ADR 0002), and no real email is sent anywhere.
- **Placeholder content:** a demo PDF, until the owner supplies one. The owner supplied the landing page video on 2026-12-24.
- **One lead magnet:** campaigns don't choose their own yet; that comes with campaign settings.
- **Load targets:** not measured yet (M6).

## M1 — completed tasks

- **Workspace and tooling.**
  - pnpm 12 workspace: `apps/web`, `apps/worker`, `packages/{config,domain,db,integrations}`.
  - TypeScript 6 strict; Biome lint/format; Vitest unit and integration projects; Playwright + axe.
  - Pinned dependencies and a committed lockfile.
- **Database.**
  - PostgreSQL 18 with Drizzle schema and SQL migrations.
  - Tables: tenancy, auth, versioned forms/policies, contacts, leads, submissions, consent ledger, activity, outbox, worker heartbeat, audit.
  - DB-enforced invariants: immutable published versions, immutable raw submissions, append-only ledgers, composite tenant foreign keys.
- **Local infrastructure.** Docker Compose (`postgres:18`) or `pnpm db:local` (no Docker).
- **Seed.** Deterministic synthetic data: 2 workspaces, 4 demo users (owner/setter/reviewer + isolation owner), and 65 leads including the five reference personas from BUILD.md. Idempotent; refuses non-local databases.
- **Auth foundation.** Better Auth email/password (sign-up disabled, rate-limited, telemetry off). Role matrix in the domain package. Workspace and role are derived server-side from membership. Same-origin check on mutations. Open-redirect guard.
- **Worker.** Transactional outbox:
  - `FOR UPDATE SKIP LOCKED` claims with leases and lease-holder fencing.
  - Full-jitter backoff, bounded attempts, dead letters, `unknown` outcomes parked for review.
  - Expired-lease recovery, kill switch, heartbeat, graceful shutdown.
- **Mock integration contracts.** Mail, Extractor (with evidence-grounding validator), Calendar (DST-aware, double-booking safe), each with a shared contract suite for future real adapters. The Voice port is intentionally deferred to M7.
- **Web.** Sign-in page, workspace overview with real seeded data (pipeline by stage, campaigns pinned to form/policy versions, worker/queue/integration status, access summary), an owner-only pipeline check, `/api/v1/me`, `/healthz`, `/readyz`, plus loading, error and empty states. Original UI following the crafted-ui skill (Base UI + shadcn, Nova direction).
- **CI.** `.github/workflows/ci.yml`: lint, typecheck, unit tests, compose validation; integration tests on a `postgres:18` service; build + seeded E2E.

## M1 — test evidence (local, 2026-12-19; details in docs/results/M1.md)

Apple M5 / macOS 26.6 / Node 26.13.0 / pnpm 12.30.1 / PostgreSQL 18.7:

- `pnpm lint`, `pnpm typecheck` and `pnpm build`: pass.
- `pnpm test`: 87 passed.
- `pnpm test:integration`: 39 passed (8 consecutive runs after the timing fix).
- `pnpm test:e2e`: 22 passed, with zero critical or serious axe violations at 360, 768 and 1440 px.

CI results: see the PR checks.

## M1 — fix found during re-verification

One integration run failed intermittently (`dead-letters jobs with an invalid payload`).

- **Cause:** `outbox_job.run_at` defaulted to `now()` with microsecond precision, while claimers compare against JavaScript `Date` values with millisecond precision. A job inserted via the column default could look "in the future" for up to 1 ms and be skipped until the next poll.
- **Fix:** migration `0002_outbox_run_at_ms.sql` sets the default to `date_trunc('milliseconds', now())`.
- **Regression test:** asserts DB-defaulted jobs have no sub-millisecond component and are claimable immediately.
- `enqueueJob` was not affected, because it always sets `run_at` from JS.

## Known limitations (general)

- Docker Compose was not run locally (no Docker on the dev machine); CI validates the compose file.
- No workspace switcher for multi-membership users.
- Dark mode is defined but has no toggle and has not been reviewed.

## M3

Ranked queue, stage view, manual and CSV intake, evidence, overrides, assignment, suppression and history implemented. Local checks passed (116 unit, 68 integration, 35 browser). See M3 checks for limits. No blocking asset dependencies for the demo.

## M4

Written answers now queue scoped mock extraction with evidence checks, retries, owner recovery and rules fallback. Local checks passed (117 unit, 72 database, 36 browser). The 150 synthetic cases include 50 held-out examples. Mock-assisted precision for qualified-now was 8/9, below target. Keep decisions with staff. Independent labels and real provider evaluation remain pending. Rubric-v2 adds partial credit, per-criterion maxima and staff ratings for obstacle and impact. Its local checks passed (119 unit, 73 database, build and both evals).

## M5

Setter tasks and outcomes, consent gates, simulated reservations, conflict protection and worker confirmations passed 121 unit, 77 integration and 38 browser checks locally. No implementation blockers. One open task per lead, fixed weekday slots, no real delivery or provider sync.

## M6

Signed Meta lead webhooks with fixtures, background CSV import with column matching, owner export, a conversion dashboard with alerts, a runbook and load scripts are implemented. Migrations 0007 and 0008 add tables and indexes only. Local checks passed (137 unit, 93 database, 45 browser, build and both evals). All load targets in EVALS.md were met on one laptop. The runs also exposed a worker crash on database restart and an unused index; both are fixed. See the results for numbers and limits.

## M9 and next task

A recorded demo, a live script, a shorter README with a system diagram, design decisions and a hosting decision are ready. `pnpm env:setup` creates local secrets. Lead pages now use plain wording, list filters live in the URL and demo leads have a staff history. After owner testing, the form takes several goals and offers only Canadian and US time zones. Booked leads can be marked Won or Lost before the meeting, and Lost frees the time. No migrations. Existing databases need `pnpm db:reset` to get the new form and demo data. Local checks passed (146 unit, 95 database, 48 browser, build and both evals). A clean install following the README worked.

Follow-up in PR #8: staff can set or correct a lead's time zone, and bookings and follow-ups show the staff member's clock beside the lead's. No migration. Local checks passed (147 unit, 96 database, 49 browser and build). The demo video was not remade for this.

PR #9: the owner's sales video replaces the empty slot on the landing page ([ADR 0009](docs/adr/0009-landing-video.md)).

PR #10: staff can record that a lead agreed to be contacted, and how, or remove that permission. This opens follow-ups and bookings for leads added by hand or CSV. No migration. Local checks passed (148 unit, 97 database, 51 browser and build).

On `feat/m7-voice-setter`: step 1 of the AI voice setter. Setters request a call, owners approve it on the new Voice page, and the worker runs it against a practice lead. Answers, bookings and opt-outs reach the lead. Migration 0009 adds two tables, so run `pnpm db:migrate`. Local checks passed (198 unit, 154 database, 54 browser and build).

Voice plan: step 2 replaces the script with Claude and tests it on the practice leads. The owner set a $25 credit, with a stop at $15. It needs an API key in `.env`. It must pass every safety check and at least 95% of conversations over three rounds. Step 3 adds a free browser voice, step 4 a natural voice through Vapi, step 5 real calls. Steps 4 and 5 need the owner's approval and a spending cap.

Next: owner review of the step 1 PR, then step 2. The planned core is complete. Other options are M8, or preparing for real ads: real offer and assets, hosting ([ADR 0007](docs/adr/0007-portfolio-demo.md) lists the gaps), real email and Meta conversion tracking. A pilot needs a business and its permission. No implementation blockers.

## Blockers / owner inputs pending

Final offer, target ICP, logo/colors, lead magnet PDF, qualification cutoffs, privacy/contact wording, desired hosting/providers. Fictional demo content is used until they arrive. The crafted-ui design skill was applied. No production claims or outbound activity.

## Resume

1. Run `pnpm install` and `pnpm env:setup`.
2. Start the database: `pnpm db:local` (or `docker compose up -d db`).
3. Run `pnpm db:setup` (or `pnpm db:reset` to rebuild the database).
4. Run `pnpm dev`.

Try the funnel at http://localhost:3000/f/agency-guide?utm_source=demo&utm_medium=paid_social&utm_campaign=agency_guide. Compare this file against `git log` and the PR checks before starting the next milestone.

M5 workflow revision on PR #5: Leads sorts by arrival or Hot score. Pipeline starts with staff action and shows six outcomes. Past meetings support dated follow-up or closure. Existing stage history is retained.
