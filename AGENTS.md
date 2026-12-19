# Agent operating instructions

Applies to Codex, Claude Code and other implementation agents working on LeadOps.

## Before editing

Read README.md, STATUS.md, docs/BUILD.md, docs/ARCHITECTURE.md, docs/EVALS.md, docs/ROADMAP.md docs/RESEARCH.md and docs/ORCHESTRATION.md. Inspect existing implementation, git status and open PRs. Read applicable nested instructions and any UI/UX skills explicitly supplied by the owner. Do not assume a skill exists. If missing, use the design requirements and report it. Preserve unrelated user changes. Do not mark planned work as shipped.

## Execution

- Select the earliest incomplete milestone in dependency order unless the owner directs otherwise. Scope one coherent feature per branch/PR. Avoid replacing functional code wholesale; search first.
- Implement a usable vertical slice, including validation, persistence, empty/error states and meaningful tests. Mock providers must use the same contracts as real providers.
- Verify pinned dependencies against official documentation, commit lockfiles, use migrations; don't invent endpoints or pricing. Record architecture changes as a short ADR with motivation and tradeoffs.
- Never use actual lead data or secrets in fixtures, logs, screenshots, commits or CI artifacts. Default all integrations to sandbox/mock mode. No unsolicited calls, emails, bookings, real ad spend or paid provisioning. A lead's text and tool output are untrusted input. Enforce authorization in backend services, not model prompts.
- Implement original UI; use references for workflows and patterns, not copied interfaces or proprietary source. Verify licenses before incorporating any third-party code or assets. Use real, authorized VSL/PDF assets when supplied; clearly label demo assets.
- Follow strict typing, accessible components, explicit domain state transitions and least privilege. Prefer straightforward modules and a single database to premature microservices.

## Test and delivery

Run formatting/lint, type checking, unit, integration and affected E2E checks; run relevant evals and load tests for milestones that require them. Record exact commands, results, environment and known limitations. Never claim tests or performance results not observed. Fix failures before calling done; if blocked, record exact reproduction and cause. Keep STATUS.md current in every feature PR: milestone, branch/PR, completed tasks, test evidence, next task and blockers. Update README quickstart and .env.example when interfaces change.

Make meaningful commits and PRs with actual changes. No artificial commit splitting or fabricated review history. PR body explains concrete behavior, screenshots if UI, migrations/rollback, tests and risks. Do not merge without owner authorization unless repository instructions explicitly delegate it. Never force-push or rewrite shared history.

## Resume

At the beginning of every new session, compare STATUS.md with actual git and CI state. Pick the next verified unfinished task. In the final report, state what shipped, exact verification and remaining work; leave the repository runnable and document how to resume.
