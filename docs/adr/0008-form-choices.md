# 0008 · Several goals, and time zones by country

**Goals.** The owner asked for prospects to choose every goal that applies, because one business can have more than one bottleneck. Forms now support a `multi_select` question, and the demo form uses it for `primary_goal`. Answers are stored as a list in form order.

Scoring gives the goal points when at least one chosen goal is relevant. Choosing more goals never adds points, so a prospect cannot raise their score by ticking everything. Existing scores do not change.

**Time zones.** A time zone question can list the countries it offers. The demo form offers Canada and the US. The server applies the same list, so a direct request cannot get around it. To serve a client elsewhere, add the country to `packages/domain/src/time-zones.ts` and list it in that client's form. A form with no country list still accepts any time zone.

**Limits.** Staff entry and CSV import still take one goal per lead. A visitor whose device reports a zone that is not listed, such as `America/Detroit`, has to pick one.

**Existing data and rollback.** No migration. Published forms are never edited, so an existing database keeps its old questions until a new form version is published, or `pnpm db:reset` for local demo data. Single-goal answers still work. After a rollback, stored goal lists would read as unknown and send those leads to review.
