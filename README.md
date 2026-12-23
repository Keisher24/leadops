# LeadOps

LeadOps turns an ad click into a ranked lead, a booked call and a measured result. It shows a small sales team who to call first, and why.

[![Hot leads ranked by score](docs/demo/hot-leads.png)](docs/demo/leadops-demo.mp4)

**[Watch the demo video](docs/demo/leadops-demo.mp4)** (captions, no sound) · [Give the demo yourself](docs/DEMO.md) · [Design decisions](docs/CASE_STUDY.md)

This is a working portfolio project that runs on your own computer. Every person and business in it is fictional. Email, calendar, Meta and AI text review are simulated, so it needs no accounts or API keys. Nothing is deployed, and no real business has used it yet.

## What it does

1. **Capture.** A landing page and short questionnaire save each lead with its campaign. Leads from Meta's own ad forms and CSV files go to the same place.
2. **Rank.** Fixed rules score fit, budget, timing and authority. Text review can add points only when it quotes the person's own words. Unclear answers go to a person.
3. **Follow up.** Staff log calls, set reminders and book meetings. Outreach is blocked without permission, and a booking needs the prospect's agreement.
4. **Measure.** The dashboard follows leads from visit to sale by campaign and shows the counts behind every rate.

| Why this score | What happened |
|---|---|
| ![Score with quoted evidence](docs/demo/lead-evidence.png) | ![Booking and history](docs/demo/booked.png) |

![Dashboard with conversion counts](docs/demo/dashboard.png)

## How it works

```mermaid
flowchart LR
  A["Landing page"] --> W
  M["Meta lead form<br/>(signed webhook)"] --> W
  C["CSV import"] --> W
  W["Web app<br/>Next.js"] -->|"lead and job saved together"| DB[("PostgreSQL")]
  DB -->|"claims jobs"| K["Background worker"]
  K -->|"results"| DB
  K --> X["Email, text review and<br/>Meta adapters<br/>(simulated by default)"]
  DB --> S["Staff: ranked leads,<br/>booking, dashboard"]
```

A lead and its follow-up work are saved in one transaction. If the worker or email provider fails, the work waits and is retried without repeating what was already done. More in [design decisions](docs/CASE_STUDY.md) and [architecture](docs/ARCHITECTURE.md).

## Run it

You need Node.js 22.12+, pnpm 12 and PostgreSQL 18 (installed, or through Docker). Run every command inside the project folder.

```bash
git clone https://github.com/Keisher24/leadops.git
cd leadops
pnpm install
pnpm env:setup          # creates .env with random local secrets; keeps values you already set
pnpm db:local           # or, with Docker: docker compose up -d db
pnpm db:setup           # creates tables and fictional demo data
pnpm dev                # web app and background worker
```

Open the [demo campaign](http://localhost:3000/f/agency-guide?utm_source=demo&utm_medium=paid_social&utm_campaign=agency_guide) as a prospect, then [sign in](http://localhost:3000/login) as staff. The password is `leadops-demo-password`.

| Account | Role |
|---|---|
| `owner@demo.leadops.test` | Full control |
| `setter@demo.leadops.test` | Works leads, no settings |
| `reviewer@demo.leadops.test` | Read-only |
| `owner@isolation.leadops.test` | A second workspace, to check that data stays separate |

To simulate a Meta lead, run `pnpm meta:fixture` in a second window. `pnpm db:reset` erases local data and starts fresh. The [walkthrough](docs/WALKTHROUGH.md) covers each feature.

## Evidence

| Check | Result |
|---|---|
| Automated tests | 146 unit, 94 database, 48 browser, run in CI |
| 10,000 submissions at 20 per second | 95% answered within 21 ms, none lost |
| 20 users on a list of 101,352 leads | 95% of requests within 174 ms |
| 10,000 jobs, worker killed partway | Each guide sent once |
| Database crash during traffic | 450 of 450 submissions kept |
| Priority on 50 held-out test leads | 44 correct by rules, 47 with simulated text review |

Load results come from one laptop running everything, so they do not predict production capacity. Test leads and labels are synthetic and were not independently reviewed. Details: [load](docs/results/M6.md), [scoring](docs/results/M4.md), [this release](docs/results/M9.md).

**Not proven yet:** time saved, extra sales, real AI accuracy, real email delivery, or the live Meta connection with a real Page. There is no settings screen, so changing scoring rules means publishing a new policy version in the database.

## Development

| Command | What it does |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm test` | Static checks and unit tests |
| `pnpm test:integration` | Tests against PostgreSQL (`TEST_DATABASE_URL`, wiped each run) |
| `pnpm build`, then `pnpm test:e2e` | Browser and accessibility tests. Needs the seeded database and a running worker (`pnpm dev:worker`) |
| `pnpm eval:rules`, `pnpm eval:ai --provider mock` | Scoring evaluation |
| `pnpm load:seed`, `pnpm benchmark:{crm,ingest,replay,worker,soak}` | [Load checks](load/README.md) on a disposable database |
| `pnpm demo:record` | Remakes the [demo video](docs/DEMO.md#remake-the-video) from the running app |

```
apps/web/              Landing page, staff app, HTTP API
apps/worker/           Background jobs: retries, recovery, dead letters
packages/domain/       Scoring rules, stages, form and policy schemas
packages/db/           Schema, migrations, queries, demo data
packages/integrations/ Email, calendar, text review and Meta adapters with simulators
packages/config/       Validated settings and safety switches
load/                  Load and failure scenarios
docs/                  Decisions, results, runbook
```

Contributors and coding agents start with [AGENTS.md](AGENTS.md) and [STATUS.md](STATUS.md). See also the [HTTP API](docs/API.md), [runbook](docs/RUNBOOK.md), [decision records](docs/adr), [build spec](docs/BUILD.md) and [roadmap](docs/ROADMAP.md).
