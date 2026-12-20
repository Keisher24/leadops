# ADR 0002: Funnel ingestion, receipts and guide delivery

- Status: accepted (M2)
- Date: 2026-12-19

## Context

M2 accepts anonymous submissions from a public landing page. They must survive retries without creating duplicate leads or emails. The prospect needs a confirmation URL with no PII in it and a download that works even if email fails. Staff need to see the truthful delivery state.

## Decisions

1. **One ingest transaction, response after commit.**
   - `ingestSubmission` (packages/db/src/services/funnel.ts) writes the contact, lead, immutable submission, consent events, activity, delivery row and `guide.deliver` outbox job together.
   - The HTTP route responds only once that transaction has committed.
2. **Advisory locks instead of retry-on-unique-violation.**
   - Two transaction-scoped locks: first on `(workspace, idempotency key)`, then on `(workspace, normalized email)`.
   - The first makes same-key retries observe the original commit: a replay (200, same receipt) or a conflict (409).
   - The second serializes genuine resubmissions from one person, so the guide resend-window check can't be raced by concurrent requests with different keys.
   - Every transaction takes the locks in the same order, so they can't deadlock.
   - The unique index on `(workspace_id, idempotency_key)` remains as the backstop.
3. **Stateless signed receipt tokens.**
   - Format: `r1.<submissionId>.<exp>.<HMAC-SHA256>`, keyed by HKDF from a dedicated `RECEIPT_SIGNING_SECRET`. That secret is separate from the auth secret so either can rotate independently.
   - Tokens are deterministic per submission, so an idempotent replay returns the identical token.
   - They carry no PII and expire after 30 days.
   - The token scopes both the receipt API and the guide download (`/g/<token>`). The guide file lives outside `public/` and is chosen from a server-side catalogue, never from client input.
4. **A `delivery` table separate from the outbox.**
   - The job payload is only `{deliveryId}`.
   - Delivery status (`queued → accepted | failed | needs_review`, or `skipped_duplicate`) is business state shown to staff and prospects. Job state is plumbing.
   - Transitions are conditional on `status = 'queued'` and the current `send_generation`, so duplicate or stale jobs are no-ops.
   - A manual retry bumps the generation, which changes the provider idempotency key.
5. **Identity conflicts are flagged, never merged.**
   - The contact is matched by normalized email.
   - A different phone for that email, or a phone already used by another contact, sets `identity_conflict` and records an activity. Existing contact data is not overwritten; only empty fields are filled.
6. **Abuse friction, not a security boundary.** A same-origin check, a honeypot field, a 32 KB body cap and an in-memory per-client rate limit.

## Tradeoffs and limitations

- **Contention on one email:** the email lock serializes concurrent submissions for that address. This is negligible for real traffic and intended for duplicates.
- **Rate limiter scope:** it is per process, keyed on `X-Forwarded-For`, which is client-controlled unless a trusted proxy sets it. A multi-instance deployment needs a shared limiter at the edge.
- **Token revocation:** stateless tokens can't be revoked individually before they expire; rotating the secret revokes all of them. That's acceptable for a free guide link. A table would be needed for per-token revocation.
- **Mock mail idempotency:** the mock mail adapter keeps its idempotency ledger in memory. If the worker crashes after the mock "sends" but before the database update, a restarted worker could "send" again. Real providers must use their own idempotency keys (the port already passes one), or route uncertain outcomes to `needs_review`.
- **Consent wording:** unticked consent boxes are not recorded as revocations, because revoking is an explicit action that will come later.
- **One guide per campaign:** campaigns do not yet choose their own lead magnet. All of them use the default guide until campaign settings ship.
