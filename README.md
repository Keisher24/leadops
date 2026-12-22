# LeadOps — AI lead qualification and appointment setting

A portfolio project that turns an ad click into a traceable, qualified sales opportunity. The initial demo needs no real ads, API credentials, phone calls or paid infrastructure.

**Status: M1–M5 merged. M6 analytics, native Meta lead fixtures, background import and load checks are on the feature branch.** You can run the public campaign funnel locally:

- A landing page with a labelled demo video slot and transcript.
- A multi-step questionnaire with UTM attribution.
- Idempotent, transactional submission ingest.
- A confirmation page with truthful guide-email status and a private PDF download.
- Guide delivery through the background worker using a mock mail adapter.
- A staff overview showing each submission's delivery state, with a Resend action.

Underneath that: role-based staff sign-in, a seeded synthetic workspace, database invariants, a transactional outbox and CI. Voice modules remain planned. Nothing is deployed. [Load results](docs/results/M6.md) come from one laptop. See [STATUS.md](STATUS.md).

## Try the CRM

Run `pnpm db:migrate` before starting an existing installation. Sign in as the demo owner, open [/app/leads](http://localhost:3000/app/leads), choose Hot and open a name. Compare the rule breakdown with submitted answers. Pick an action, enter a reason and save. Check History and the matching stage in [/app/pipeline](http://localhost:3000/app/pipeline).

At [/app/import](http://localhost:3000/app/import), add one lead or match and check a CSV before saving. Try this synthetic CSV once.

```csv
full_name,email,company,operating_status,primary_goal,business_budget,buy_timeline,decision_authority
Lee Demo,lee-m3@example.test,Sample Studio,active,improve_conversion,2000_4999,now_14d,shared
```

Imported leads have no follow-up consent. No email jobs are queued. See [verification and limits](docs/results/M3.md).

## Try the dashboard, import and Meta fixtures (M6)

On an existing checkout run `pnpm install` and `pnpm db:migrate`. Run `pnpm db:reset` instead if you want the demo Meta form and visit counts; it erases local data. Restart `pnpm dev`.

1. Open [/app/dashboard](http://localhost:3000/app/dashboard) as any role. Filter by date, campaign or assignee. Rates show their counts, and N/A means there is nothing to divide by.
2. At [/app/import](http://localhost:3000/app/import), choose a CSV of up to 10,000 rows. Match its columns, check the problems, then import in the background. Owners can also export leads there.
3. For a simulated Meta lead, set `META_APP_SECRET` and `META_VERIFY_TOKEN` in `.env` to any random values and restart. Run `pnpm meta:fixture`, then search Leads for the address it prints. `pnpm meta:fixture 900003123` sends an unrecognized budget, which goes to review. Send the same id twice and no second lead appears.

Problems show under **Needs attention**. The [runbook](docs/RUNBOOK.md) covers each one.

## Try setter follow-up and booking (M5)

On an existing checkout run `pnpm install`, `pnpm db:migrate` and `pnpm dev` with PostgreSQL running. No new secrets are needed.

1. Sign in as setter or owner. Open Alex Demo in Leads, or submit a new funnel lead with human follow-up permission.
2. Log **no answer**, add a future local time and note, then save. Check **Pipeline → Didn’t answer** and, once due, **Follow-up due**. One task per lead follows its current owner. Queue times are UTC.
3. Log **answered** and leave the date empty to close the callback. The lead moves to **Contacted**. Verify their fit in conversation.
4. Choose an available time, confirm the fictional prospect agreed to the time and zone, and book. Refresh to see **Confirmation simulated** once the worker runs. The simulator offers 30-minute meetings on weekdays from 9 am to 5 pm New York time. No external mail, invitations or calls are sent.
5. On a separate lead, use **Mark do not contact** to suppress outreach. Suppression also blocks pending confirmations.

## Try written evidence (M4)

Start PostgreSQL with `pnpm db:local` if needed. Run `pnpm db:setup` and then `pnpm dev`. Open Alex Demo from Leads and refresh after the worker finishes. Under Written evidence, compare the cited obstacle and impact with Submitted answers. To test a fresh lead, put “Our leads are poor quality. We lost 8 bookings last month.” in the obstacle field. The demo policy awards ten points for each matching statement. Owners can retry a failed text review from Update lead with a reason.

The local mock uses limited sentence patterns. Staff should verify budget and purchase readiness. Run `pnpm eval:rules` and `pnpm eval:ai --provider mock` for the [comparison and limitations](docs/results/M4.md).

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
cp .env.example .env                      # then set BETTER_AUTH_SECRET and RECEIPT_SIGNING_SECRET
                                          # (each 32+ chars, e.g. `openssl rand -base64 32`)

# Database: pick one
docker compose up -d db                   # Docker: postgres:18 with leadops + leadops_test databases
pnpm db:local                             # No Docker: repo-local Postgres from installed binaries (data in .local/)

pnpm db:setup                             # apply migrations + seed synthetic demo data
pnpm dev                                  # web on http://localhost:3000 and the background worker
```

Open the demo campaign as a prospect would arrive from an ad (any address on the reserved `.test` domain works; add `+mock-rejected` before the `@` to simulate a bounced guide email):

```
http://localhost:3000/f/agency-guide?utm_source=demo&utm_medium=paid_social&utm_campaign=agency_guide
```

Email is never really sent: the mock mail adapter records a simulated send and the confirmation page says so. Then sign in with a synthetic demo account (`DEMO_MODE=true` lists them on the sign-in page). All passwords are `leadops-demo-password` unless you set `SEED_DEMO_PASSWORD`:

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
| `pnpm meta:fixture [id]` | Sign and send one synthetic Meta lead to the local app |
| `pnpm load:seed`, `pnpm benchmark:{crm,ingest,replay,worker,soak}` | Load checks on a disposable `*_load` database ([setup](load/README.md)) |
| `pnpm --filter @leadops/worker enqueue:ping` | Enqueue a no-op job to check the worker pipeline |

Health endpoints: `GET /healthz` (liveness) and `GET /readyz` (database and worker status, no secrets).

HTTP API (see [ADR 0002](docs/adr/0002-funnel-ingestion-and-receipts.md)):

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/funnels/:slug` | Published questions and branding (no private config) |
| `POST /api/v1/funnels/:slug/submissions` | Idempotent submission. Returns 201 with a receipt, or 200 for a replay. Errors: 409 (key conflict or form version changed), 422 (invalid answers), 400, 403, 413, 415, 429 |
| `GET /api/v1/receipts/:token` | Guide status for one receipt, with no personal data |
| `GET /g/:token` | Private guide download (fallback if email fails) |
| `POST /api/v1/funnels/:slug/visits` | Adds one to an anonymous daily visit total |
| `GET, POST /api/v1/webhooks/meta` | Meta subscription check and signed lead notifications. 404 until configured |
| `GET /api/v1/leads` | Staff: queue with `view`, `stage`, `q` and `page` |
| `POST /api/v1/imports`, `GET /api/v1/imports/:id`, `POST /api/v1/imports/:id/start` | Owner or setter: check a CSV, read progress, start the import |
| `GET /api/v1/exports/leads` | Owner: CSV of safe fields, audited |
| `POST /api/v1/jobs/replay` | Owner: retry failed imports and Meta leads |
| `POST /api/v1/deliveries/:id/retry` | Staff (owner or setter): resend a failed guide email |

To regenerate the demo PDF: `node apps/web/scripts/generate-demo-guide.mjs`. To refresh the evidence screenshots: `SCREENSHOTS=1 pnpm test:e2e`.

### Repository layout

```
apps/web/              Next.js app: public funnel (/f, /g), sign-in, workspace UI, /api/v1, health checks
apps/worker/           Outbox dispatcher (leases, retries, dead letters, heartbeat) and job handlers
packages/config/       Zod-validated environment, provider guard, kill switch
packages/domain/       Roles, stages, form/policy schemas, answer validation, attribution, receipts, job contracts
packages/db/           Drizzle schema, SQL migrations (incl. DB invariants), repositories, ingest service, seed
packages/integrations/ Adapter ports, deterministic mocks, shared contract test suites
load/                  Load and failure scenarios
docs/RUNBOOK.md        What each alert means and how to recover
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
