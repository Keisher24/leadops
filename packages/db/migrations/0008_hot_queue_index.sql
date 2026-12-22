-- Serves the Hot queue in rank order. The predicate and score expression must stay identical
-- to the ones in packages/db/src/services/crm.ts or the planner will ignore this index.
CREATE INDEX "lead_hot_idx" ON "lead" USING btree (
  "workspace_id", ((("assessment" ->> 'score'))::int) DESC NULLS LAST, "created_at", "id"
) WHERE coalesce("override_segment", "assessment" ->> 'segment', 'review') = 'qualified_now';
