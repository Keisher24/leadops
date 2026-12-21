ALTER TABLE "activity" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "contact" ADD COLUMN "suppressed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN "assessment" jsonb;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN "verified" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "lead" ADD COLUMN "override_segment" text;
