# Load checks

These scripts delete and create data. They accept only a local database whose name ends in `_load`, and `soak` also stops and restarts its PostgreSQL cluster. Use a separate cluster:

```bash
export PATH=/opt/homebrew/opt/postgresql@18/bin:$PATH   # wherever PostgreSQL 18 lives
echo leadops > /tmp/pw
initdb -D /tmp/leadops-load-pg -U leadops --pwfile=/tmp/pw --auth=scram-sha-256 --encoding=UTF8 --locale=C
pg_ctl -D /tmp/leadops-load-pg -l /tmp/leadops-load-pg/log -o "-p 55432 -k /tmp -c listen_addresses=localhost" -w start
PGPASSWORD=leadops createdb -h localhost -p 55432 -U leadops leadops_load

export LOAD_DATABASE_URL=postgres://leadops:leadops@localhost:55432/leadops_load
export LOAD_PGDATA=/tmp/leadops-load-pg
export META_APP_SECRET=load-only-app-secret-000 META_VERIFY_TOKEN=load-only-verify-token
pnpm load:seed --leads=100000

pnpm build
(cd apps/web && DATABASE_URL=$LOAD_DATABASE_URL APP_URL=http://localhost:3100 \
  SUBMISSION_RATE_LIMIT_PER_MINUTE=10000 pnpm exec next start --port 3100)
```

In another terminal with the same variables:

| Command | Worker needed | What it checks |
|---|---|---|
| `pnpm benchmark:crm` | no | 20 setters on the lead queue, filter counts, ordering |
| `pnpm benchmark:replay` | yes | 100 identical submissions and provider events at once |
| `pnpm benchmark:ingest` | yes | 10,000 submissions at 20/s, then 50/s for 30 s, reconciled (9 min) |
| `pnpm benchmark:worker` | no, starts its own | 10,000 jobs at 100 ms each with failures and a hard kill |
| `pnpm benchmark:soak` | no, starts its own | Provider 429/500 and a database crash during traffic |

Where a worker is needed, run `DATABASE_URL=$LOAD_DATABASE_URL APP_URL=http://localhost:3100 pnpm --filter @leadops/worker start`. Run one scenario at a time. Afterwards stop the cluster with `pg_ctl -D /tmp/leadops-load-pg stop` and delete its directory.
