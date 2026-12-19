# LeadOps — AI lead qualification and appointment setting

A portfolio project that turns an ad click into a traceable, qualified sales opportunity. The initial demo needs no real ads, API credentials, phone calls or paid infrastructure.

**Status: M1 (repository foundation) implemented.** You can run the local workspace: authenticated staff sign-in with roles, a seeded synthetic workspace, the database with migrations and invariants, the background worker with a transactional outbox, mock integration contracts and CI. The public funnel, CRM screens, qualification, booking and voice modules are not built yet. No deployment or benchmarks exist. See [STATUS.md](STATUS.md).

## User journeys

- Prospect: campaign landing page → video sales letter (VSL) → free guide CTA → questionnaire → confirmation → receives the guide.
- Setter: ranked CRM queue → evidence-backed qualification brief → follow-up → booking → outcome.
- Owner: configure qualification criteria, track conversion by campaign, and review automation failures and overrides.
- Optional AI voice setter (after core OS): with eligible lead and human approval, call, verify missing details, offer a real calendar slot, book once, log outcome.

- Optional AI voice receptionist: answer incoming calls, consult approved business information, capture/qualify leads, book appointments and hand off to staff. Both voice modules share the same CRM and calendar, with separate permissions and scripts.

## Local quickstart

Requirements: Node.js 22.12+ (CI uses 26, see `.nvmrc`), pnpm 12 (`packageManager` in package.json), and PostgreSQL 18 (via Docker *or* locally installed binaries). No API keys or paid services.

```bash
pnpm install
cp .env.example .env                      # then set BETTER_AUTH_SECRET, e.g. `openssl rand -base64 32`

# Database: pick one
docker compose up -d db                   # Docker: postgres:18 with leadops + leadops_test databases
pnpm db:local                             # No Docker: repo-local Postgres from installed binaries (data in .local/)

pnpm db:setup                             # apply migrations + seed synthetic demo data
pnpm dev                                  # web on http://localhost:3000 and the background worker
```

Sign in with a synthetic demo account (`DEMO_MODE=true` lists them on the sign-in page). All passwords are `leadops-demo-password` unless you set `SEED_DEMO_PASSWORD`:

| Account | Role |
|---|---|
| `owner@demo.leadops.test` | Owner: full control of the demo workspace |
| `setter@demo.leadops.test` | Setter: works leads, no settings |
| `reviewer@demo.leadops.test` | Read-only reviewer |
| `owner@isolation.leadops.test` | Owner of a second workspace (used to verify tenant isolation) |

### Checks

| Command | What it runs |
|---|---|
| `pnpm lint` | Biome lint + format check |
| `pnpm typecheck` | TypeScript in every package |
| `pnpm test` | Unit tests (no database) |
| `pnpm test:integration` | Integration tests against real Postgres (`TEST_DATABASE_URL`, wiped each run) |
| `pnpm build` then `pnpm test:e2e` | Production build, then Playwright + axe accessibility checks (needs the seeded database) |
| `pnpm db:reset` | Drop, migrate and re-seed the local database (refuses non-local hosts) |
| `pnpm --filter @leadops/worker enqueue:ping` | Enqueue a no-op job to check the worker pipeline |

Health endpoints: `GET /healthz` (liveness) and `GET /readyz` (database and worker status, no secrets).

### Repository layout

```
apps/web/              Next.js app: sign-in, workspace UI, /api/v1, health checks
apps/worker/           Outbox dispatcher (leases, retries, dead letters, heartbeat)
packages/config/       Zod-validated environment, provider guard, kill switch
packages/domain/       Roles/permissions, stages, versioned form + policy schemas, job contracts
packages/db/           Drizzle schema, SQL migrations (incl. DB invariants), repositories, seed
packages/integrations/ Adapter ports, deterministic mocks, shared contract test suites
docs/adr/              Architecture decision records
docs/results/          Recorded verification evidence per milestone
```

## Start here

1. Read [AGENTS.md](AGENTS.md) (also used by Claude via [CLAUDE.md](CLAUDE.md)).
2. Read the [master build specification](docs/BUILD.md), [architecture and contracts](docs/ARCHITECTURE.md), [evaluation plan](docs/EVALS.md), [roadmap](docs/ROADMAP.md), and [phasing and orchestration](docs/ORCHESTRATION.md).
3. Start the first incomplete milestone in [STATUS.md](STATUS.md). Run tests and record evidence before each PR.

## Product decisions

A focused funnel-to-CRM application, not a general-purpose CRM clone. The demo offer is a fictional B2B marketing agency; all sample content, contacts, scores and performance data are synthetic. Business-specific assets and qualification policy will be provided later. Design inspiration is documented in [research](docs/RESEARCH.md).

The system separates qualification, priority, pipeline stage and communication permission. Structured rules apply the business policy; AI interprets free text and produces cited evidence, uncertainty and suggested questions. A lower budget or urgency is a reason for review/nurture when appropriate, not license to invent information.

Local runs use mock adapters by default. Any real provider calls require explicit configuration and authorization. Do not include customer PII, secrets or fabricated metrics in a public repository.
