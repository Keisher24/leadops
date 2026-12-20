# ADR 0001: Foundation stack for M1

- Status: accepted (M1)
- Date: 2026-12-19

## Context

ARCHITECTURE.md proposes a TypeScript monorepo with Next.js, PostgreSQL, Zod, a separate worker with a Postgres-backed queue and transactional outbox, and an established auth library. Some choices were left open (Prisma vs Drizzle, pg-boss vs alternatives, auth library). The M1 exit gate requires a runnable workspace, migrations, seed, mock contracts, an auth foundation, CI and a reproducible quickstart without paid services.

Versions were checked against the npm registry on 2026-12-19 and pinned exactly. Lockfile committed.

## Decisions

| Area | Choice | Why | Tradeoffs |
|---|---|---|---|
| Package manager | pnpm 12.30.1 workspaces (`apps/*`, `packages/*`) | Strict dependency isolation, fast installs. Build scripts denied by default; only `esbuild` approved (`allowBuilds`). | Strict layout means the root cannot import package deps; test setup lives inside `@leadops/db`. |
| Language | TypeScript **6.0.3** (not 7.x) | TS 7 (native compiler) is `latest`, but its JS API differs. Next.js 16.5 supports TS 7 only via the CLI checker path. TS 6 keeps editor plugins and tooling predictable. | Slower type checks than TS 7. Revisit once tooling settles. |
| Web | Next.js 16.5.3 App Router, React 19.3, Tailwind 4.3 | Server components keep DB access server-side. Next 16 uses `proxy.ts` (formerly middleware), per bundled docs. | Turbopack bundles workspace TS source (`transpilePackages`). The migrations folder is kept out of the web bundle (`@leadops/db/migrate`). |
| ORM / migrations | Drizzle ORM 0.45.4 + drizzle-kit 0.31.11, node-postgres 8.23 | SQL-first schema, plain SQL migrations reviewable in PRs, custom SQL migrations for triggers and checks, no binary engine. | Fewer guardrails than Prisma. Raw SQL is used for `FOR UPDATE SKIP LOCKED` claims. |
| Database invariants | Enforced in Postgres (migration `0001_invariants.sql`) | Published form/policy versions are immutable, raw submission evidence is immutable, and audit/consent ledgers are append-only. Composite `(workspace_id, id)` foreign keys prevent cross-tenant references. These hold even if application code has a bug. | Requires plpgsql triggers. Erasure works through cascades and FK set-null (explicitly permitted by the trigger). |
| Queue | Own transactional outbox table + lease-based claiming (`FOR UPDATE SKIP LOCKED`), not pg-boss | The outbox must be written in the same transaction as the business change. A single table gives that directly: dedupe keys, bounded attempts, full-jitter backoff, dead letters, lease recovery and lease-holder fencing, all covered by integration tests. | We own ~200 lines of queue code. Revisit pg-boss if we need cron, priorities or fan-out. Scale behaviour is measured in M6. |
| Auth | Better Auth 1.7.31 (email/password, Drizzle adapter, `nextCookies`) | Maintained, framework-agnostic, works with our schema and Drizzle. Hashing uses the library (scrypt), not custom crypto. Sign-up disabled (owner-provisioned staff); sign-in rate-limited; telemetry disabled. | Library tables (`user`, `session`, `account`, `verification`) follow its schema. Role and workspace live in our own `membership` table, so authorization stays in our code, not the auth library. |
| Authorization | Role matrix in `@leadops/domain`; actor derived server-side from session + membership; same-origin check on cookie-authenticated mutations | Roles: owner, setter, read-only reviewer. Cross-workspace access is tested at DB, API and E2E levels. | Workspace switching for multi-membership users is deferred until it is needed (M3+). The first membership is used. |
| Integrations | Ports + deterministic mocks + shared contract suites (`@leadops/integrations/testing`) for Mail, Extractor, Calendar | Standard outcome type `success / retryable / permanent / unknown`. Timeouts on side effects become `unknown` (reconcile, never blind retry). Real adapters must pass the same suites. | The **Voice port is intentionally not defined yet**: voice is optional and gated behind the core OS release (ORCHESTRATION.md). LeadSource normalization is defined with the ingest contract in M2. |
| Config | Zod-validated env (`@leadops/config`); provider enums accept only `mock` until a live adapter exists; `LIVE_INTEGRATIONS_ENABLED` guard; `WORKFLOWS_ENABLED` kill switch | Misconfiguration fails fast with readable errors, and secrets are redacted in logs. | Adding a live provider requires a code change plus an explicit flag, by design. |
| UI | shadcn/ui 4.24 with **Base UI** primitives (`--base base`), preset Nova, zinc base + one teal accent, Geist fonts via the `geist` package (OFL-1.1, self-hosted) | Follows the owner-supplied crafted-ui skill: semantic tokens, hairlines, accessible primitives. Self-hosted fonts mean no third-party font requests. | Vendored components live in `apps/web/src/components/ui`. A separate `packages/ui` is deferred until a second consumer exists (the M2 public funnel may justify it). |
| Lint/format | Biome 2.6 (lint + format, a11y rules on) | One fast tool; Next 16 no longer ships `next lint`. | Fewer React-specific rules than eslint-plugin-react-hooks. Revisit if hook bugs appear. |
| Tests | Vitest 5 projects (`unit`, `integration` on real Postgres), Playwright 1.66 + axe-core | Integration tests run against a real database (schema recreated from migrations each run), never mocks. | Integration tests run serially against one DB. |
| Local DB | Docker Compose (`postgres:18`) **or** `pnpm db:local` (repo-local Postgres via installed binaries) | Not every contributor has Docker; the script keeps data in `.local/` (gitignored). | Two paths to document. CI uses the official `postgres:18` service container. |

## Consequences

- `pnpm db:setup` (migrate + seed) plus `pnpm dev` gives a working, authenticated workspace with synthetic data and no external calls.
- Later milestones add tables through new Drizzle migrations; published configuration versions cannot be edited in place.
- Containerizing web/worker for deployment is deferred to the hosting decision (M9). Compose currently provides the database only.
