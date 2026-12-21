ALTER TABLE "lead" ADD COLUMN "enrichment" jsonb;
--> statement-breakpoint
-- If the worker dies on its last attempt there is no handler to update the lead.
CREATE FUNCTION leadops_dead_enrichment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE lead SET enrichment = enrichment || jsonb_build_object(
    'status', 'failed', 'attempt', NEW.attempts, 'error', 'worker_unavailable')
  WHERE workspace_id = NEW.workspace_id AND id::text = NEW.payload->>'leadId'
    AND enrichment->>'status' IN ('pending','retrying')
    AND NEW.dedupe_key = concat(enrichment->>'submissionId', ':', enrichment->>'hash');
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER dead_enrichment AFTER UPDATE OF state ON outbox_job
  FOR EACH ROW WHEN (NEW.type = 'lead.enrich' AND NEW.state = 'dead')
  EXECUTE FUNCTION leadops_dead_enrichment();
