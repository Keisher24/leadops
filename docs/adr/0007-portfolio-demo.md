# 0007 · Portfolio demo and hosting

**Decision.** Publish a recorded demo and a local quickstart. Do not host a public instance yet. The owner chose a demo first and real ads later, and a video costs nothing to run and cannot be abused.

**Before any public instance.** These are gaps today, not preferences:

- Rate limits are per process and trust `X-Forwarded-For`. They need a shared store and a trusted proxy.
- Demo passwords are public. A shared demo needs scheduled resets or read-only access.
- Secrets, TLS, automated backups and a tested restore depend on the host.
- Real leads also need approved privacy wording, retention rules and a real email provider.

**Recording.** `pnpm demo:record` drives the real app with Playwright and films it. A hand-made screen recording would be quicker once, but could not be checked or remade after a change. The video is committed because it is small and should match the commit it shows. Chrome runs at a native 1.5 scale because emulated scaling films at 1x and blurs the text. Captions sit below the app so they never cover it.

**Demo data.** Seeded leads now carry a plausible staff history, and worked leads always have an owner and follow-up permission. Before this, the demo dashboard showed no contacts, bookings or wins. This changes seed data only. Existing databases keep theirs until `pnpm db:reset`.

**List state in the URL.** Lead filters, search and page moved from component state to the URL, so links, reload and Back keep them. Each change is now a page navigation.

**Rollback.** No migrations. Revert the commit.
