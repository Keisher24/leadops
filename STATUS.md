# Implementation status

As of 2026-12-19: M1 (repository foundation) is implemented on branch `chore/m1-bootstrap` and awaiting owner review. No funnel, CRM, qualification, booking or voice features exist yet.

Current state (resumed after the owner's pause):
- [PR #1](https://github.com/Keisher24/leadops/pull/1) is open, mergeable and has CI passing. It awaits owner review; merging requires owner authorization.
- Worktree: `/Users/enrayliu/orca/workspaces/leadops/LeadOps`, branch `chore/m1-bootstrap`.
- Re-verification after the pause found an intermittent outbox timing bug. It is fixed by migration `0002_outbox_run_at_ms.sql` with a regression test (details below).

| Milestone | State | Evidence |
|---|---|---|
| M0 — product specification | Complete | README and docs in repository |
| M1 — repository foundation | Implemented, PR open for owner review | Branch `chore/m1-bootstrap`, [PR #1](https://github.com/Keisher24/leadops/pull/1); local results in [docs/results/M1.md](docs/results/M1.md); decisions in [ADR 0001](docs/adr/0001-foundation-stack.md) |
| M2 — public funnel and durable ingestion | Not started (next) | — |
| M3 — CRM and manual qualification | Not started | — |
| M4 — AI extraction, ranking and evaluations | Not started | — |
| M5 — communications and booking | Not started | — |
| M6 — Meta integration fixtures, analytics and core scale verification | Not started | — |
| M7 — optional voice setter simulator and adapter | Deferred until core OS verified | — |
| M8 — optional voice receptionist simulator and adapter | Deferred until core OS verified | — |
| M9 — portfolio delivery and pilot | Not started | — |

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

## Fix found during re-verification

One integration run failed intermittently (`dead-letters jobs with an invalid payload`).

- **Cause:** `outbox_job.run_at` defaulted to `now()` with microsecond precision, while claimers compare against JavaScript `Date` values with millisecond precision. A job inserted via the column default could look "in the future" for up to 1 ms and be skipped until the next poll.
- **Fix:** migration `0002_outbox_run_at_ms.sql` sets the default to `date_trunc('milliseconds', now())`.
- **Regression test:** asserts DB-defaulted jobs have no sub-millisecond component and are claimable immediately.
- `enqueueJob` was not affected, because it always sets `run_at` from JS.

## Known limitations

- Docker Compose was not run locally (no Docker on the dev machine); CI validates the compose file.
- No load or performance measurements yet (M6).
- No workspace switcher for multi-membership users.
- Dark mode is defined but has no toggle and has not been reviewed.

## Next task

M2 `feat: capture funnel leads reliably`:
- `/f/[slug]` landing page with a demo VSL slot and an original placeholder PDF.
- Multi-step questionnaire driven by the published form version.
- `POST /api/v1/funnels/:slug/submissions`: idempotency key, server-side validation, transactional lead + submission + consent + outbox write.
- Opaque confirmation receipt, guide delivery job using the mock Mail adapter, UTM attribution, dedupe, E2E.

## Blockers / owner inputs pending

Final offer, target ICP, logo/colors, VSL, lead magnet PDF, qualification cutoffs, privacy/contact wording, desired hosting/providers. Fictional demo content is used until they arrive. The crafted-ui design skill was available and applied. No production claims or outbound activity.

## Resume

Run `pnpm install`, then `pnpm db:local` (or `docker compose up -d db`), then `pnpm db:setup`, then `pnpm dev`. Compare this file against `git log` and the PR checks before starting M2.
