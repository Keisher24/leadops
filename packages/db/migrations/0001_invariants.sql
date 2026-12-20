-- Database-level invariants that must hold regardless of application code paths.

-- 1. Published form/policy versions are immutable. Allowed transitions:
--    draft -> (any edit, publish), published -> retired (status only). No deletes once published.
CREATE OR REPLACE FUNCTION leadops_guard_published_version() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION '% % is % and cannot be deleted', TG_TABLE_NAME, OLD.id, OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'draft' THEN
    RETURN NEW;
  END IF;
  IF NEW.definition IS DISTINCT FROM OLD.definition
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
     OR NEW.published_at IS DISTINCT FROM OLD.published_at THEN
    RAISE EXCEPTION '% % is % and immutable', TG_TABLE_NAME, OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (NEW.status = OLD.status OR (OLD.status = 'published' AND NEW.status = 'retired')) THEN
    RAISE EXCEPTION 'invalid status transition % -> % on %', OLD.status, NEW.status, TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER form_version_immutable BEFORE UPDATE OR DELETE ON "form_version"
  FOR EACH ROW EXECUTE FUNCTION leadops_guard_published_version();
--> statement-breakpoint
CREATE TRIGGER policy_version_immutable BEFORE UPDATE OR DELETE ON "policy_version"
  FOR EACH ROW EXECUTE FUNCTION leadops_guard_published_version();
--> statement-breakpoint
-- form_key / policy_key columns differ per table; guard them separately.
CREATE OR REPLACE FUNCTION leadops_guard_version_key() RETURNS trigger AS $$
BEGIN
  IF OLD.status <> 'draft' AND to_jsonb(NEW) ->> TG_ARGV[0] IS DISTINCT FROM to_jsonb(OLD) ->> TG_ARGV[0] THEN
    RAISE EXCEPTION '% key is immutable once published', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER form_version_key_immutable BEFORE UPDATE ON "form_version"
  FOR EACH ROW EXECUTE FUNCTION leadops_guard_version_key('form_key');
--> statement-breakpoint
CREATE TRIGGER policy_version_key_immutable BEFORE UPDATE ON "policy_version"
  FOR EACH ROW EXECUTE FUNCTION leadops_guard_version_key('policy_key');
--> statement-breakpoint
-- A version must have a published_at timestamp iff it is not a draft.
ALTER TABLE "form_version" ADD CONSTRAINT "form_version_published_at_ck"
  CHECK ((status = 'draft') = (published_at IS NULL));
--> statement-breakpoint
ALTER TABLE "policy_version" ADD CONSTRAINT "policy_version_published_at_ck"
  CHECK ((status = 'draft') = (published_at IS NULL));
--> statement-breakpoint

-- 2. Raw submission evidence is immutable (normalized fields may be re-derived).
CREATE OR REPLACE FUNCTION leadops_guard_submission() RETURNS trigger AS $$
BEGIN
  IF NEW.answers IS DISTINCT FROM OLD.answers
     OR NEW.request_hash IS DISTINCT FROM OLD.request_hash
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.form_version_id IS DISTINCT FROM OLD.form_version_id
     OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
     OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
    RAISE EXCEPTION 'submission % raw fields are immutable', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER submission_immutable BEFORE UPDATE ON "submission"
  FOR EACH ROW EXECUTE FUNCTION leadops_guard_submission();
--> statement-breakpoint

-- 3. Audit and consent ledgers are append-only. Deletion happens only through
--    workspace/contact cascade (retention/erasure), never by row update.
CREATE OR REPLACE FUNCTION leadops_append_only() RETURNS trigger AS $$
DECLARE
  nullable_refs text[] := TG_ARGV;
  ref text;
BEGIN
  -- Only permitted update: FK "ON DELETE SET NULL" clearing a listed reference column.
  IF (to_jsonb(NEW) - nullable_refs) = (to_jsonb(OLD) - nullable_refs) THEN
    FOREACH ref IN ARRAY nullable_refs LOOP
      IF to_jsonb(NEW) ->> ref IS DISTINCT FROM to_jsonb(OLD) ->> ref AND to_jsonb(NEW) ->> ref IS NOT NULL THEN
        RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'check_violation';
      END IF;
    END LOOP;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER audit_event_append_only BEFORE UPDATE ON "audit_event"
  FOR EACH ROW EXECUTE FUNCTION leadops_append_only('actor_user_id');
--> statement-breakpoint
CREATE TRIGGER consent_event_append_only BEFORE UPDATE ON "consent_event"
  FOR EACH ROW EXECUTE FUNCTION leadops_append_only('actor_user_id', 'submission_id');
--> statement-breakpoint

-- 4. Outbox sanity.
ALTER TABLE "outbox_job" ADD CONSTRAINT "outbox_attempts_ck" CHECK (attempts >= 0 AND max_attempts >= 1);
--> statement-breakpoint
ALTER TABLE "outbox_job" ADD CONSTRAINT "outbox_lease_ck"
  CHECK ((state = 'running') = (locked_until IS NOT NULL));
--> statement-breakpoint
ALTER TABLE "lead" ADD CONSTRAINT "lead_version_ck" CHECK (version >= 1);
