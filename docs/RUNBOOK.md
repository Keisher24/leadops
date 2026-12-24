# Runbook

Alerts appear under **Needs attention** on `/app/dashboard`. They are computed when the page loads; nothing sends a notification. `GET /healthz` is liveness. `GET /readyz` returns 503 only when the database is unreachable and reports the worker separately.

| Alert | Raised when | First step |
|---|---|---|
| Worker not running | No heartbeat for 60 s | Start `pnpm --filter @leadops/worker start` and read its log. Accepted work waits in the database. |
| Background work behind | Oldest due job is over 5 min late | Check the worker, then `WORKFLOWS_ENABLED`. If it is healthy, raise `WORKER_CONCURRENCY` or start another worker. |
| Import or Meta jobs stopped | Such a job used all attempts or failed for good | Fix the cause below, then an owner selects **Retry failed jobs**. Both kinds are safe to repeat. |
| Guide email uncertain | Provider outcome unknown | Check with the provider before using Resend on Overview. It may already have been sent. |
| Guide email failed | Provider refused, or retries ran out | Correct the cause, then Resend on Overview. |
| Written answer needs review | Text review failed | Open the lead. Rules still score it. An owner can retry from Update lead. |

## Stop everything

Set `WORKFLOWS_ENABLED=false` and restart the worker. It claims no jobs. The funnel and CRM keep working and work queues up.

## Meta leads

Event states and issue codes are in `inbound_event`. They contain provider ids, never contact details.

```sql
select state, issues, count(*) from inbound_event group by 1, 2 order by 3 desc;
```

- `provider_rejected`: the lead was deleted, or the token lost access. Check the token first.
- `email_invalid` / `full_name_invalid`: the form did not collect a usable value. Not recoverable by retrying.
- `mapping_inactive`: the mapping or its campaign is off. Turn it on, then retry.
- `option_unmapped:<question>` on a processed event: the form has an answer the mapping does not know. The lead was saved with that answer unknown. Update `field_map` for later leads.
- `unmapped`: a signed event arrived for a page and form nobody mapped. There is no screen for mappings yet. Add a `lead_source_mapping` row, then attach and queue the waiting events in one transaction:

```sql
begin;
with m as (select * from lead_source_mapping where id = '<mapping id>'), e as (
  update inbound_event i set state = 'received', workspace_id = m.workspace_id, mapping_id = m.id from m
  where i.state = 'unmapped' and i.reference->>'pageId' = m.page_id and i.reference->>'formId' = m.form_id
  returning i.id, i.workspace_id)
insert into outbox_job (workspace_id, queue, type, payload, dedupe_key, correlation_id)
  select workspace_id, 'imports', 'meta.ingest', jsonb_build_object('eventId', id), id, 'runbook' from e;
commit;
```

**Turning on the live reader** needs owner approval, a Page subscription to `leadgen`, `META_APP_SECRET` and `META_VERIFY_TOKEN` in web, and `META_PROVIDER=graph`, `META_ACCESS_TOKEN` and `LIVE_INTEGRATIONS_ENABLED=true` in the worker. Test one lead with Meta's testing tool first; this path has never run against a real Page. Meta retries unacknowledged events for up to 36 hours, so a longer outage loses events, which then need a manual export from Meta.

## AI calls

- **Needs a check** on the Voice page: the provider did not confirm the call, or the worker stopped during it. The person may have been reached, so nothing is redialled. Check what happened, then close it as an owner.
- **Approved but not starting:** it waits for calling hours, for the call in progress, or for the limit of 20 in 24 hours. The page shows the planned time. Also check that the worker is running.
- **Stop all calls:** set `WORKFLOWS_ENABLED=false` and restart the worker. This stops every background job.

## Database

- **Outage:** the funnel returns 5xx and the browser keeps the answers, so the same submission can be retried safely with its key. The worker reconnects by itself.
- **Slow Leads page:** run `explain (analyze, buffers)` on the query. It should use `lead_ws_created_idx` or `lead_hot_idx`. Run `analyze lead` after bulk changes.
- **Backup and restore:** `pg_dump -Fc "$DATABASE_URL" > leadops.dump`, then `pg_restore --no-owner -d "$NEW_DATABASE_URL" leadops.dump`. Automated backups depend on the host and are not set up.
- **Rollback:** see the last section of [ADR 0006](adr/0006-core-operations.md).
