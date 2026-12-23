# HTTP API

Routes that exist today. [ARCHITECTURE.md](ARCHITECTURE.md) also lists planned ones. Idempotency and receipts are explained in [ADR 0002](adr/0002-funnel-ingestion-and-receipts.md).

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

Health: `GET /healthz` (liveness) and `GET /readyz` (database and worker status, no secrets).
