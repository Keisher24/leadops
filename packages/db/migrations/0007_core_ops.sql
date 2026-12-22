CREATE TYPE "public"."import_row_state" AS ENUM('ready', 'invalid', 'duplicate', 'imported');--> statement-breakpoint
CREATE TYPE "public"."import_state" AS ENUM('draft', 'running', 'completed');--> statement-breakpoint
CREATE TYPE "public"."inbound_event_state" AS ENUM('received', 'processed', 'failed', 'unmapped');--> statement-breakpoint
CREATE TABLE "campaign_visit" (
	"workspace_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	"day" date NOT NULL,
	"visits" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "campaign_visit_pk" PRIMARY KEY("campaign_id","day")
);
--> statement-breakpoint
CREATE TABLE "import_batch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	"created_by_user_id" text,
	"state" "import_state" DEFAULT 'draft' NOT NULL,
	"total_rows" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	CONSTRAINT "import_batch_ws_id_uq" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "import_row" (
	"workspace_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"state" "import_row_state" NOT NULL,
	"error" text,
	"data" jsonb,
	CONSTRAINT "import_row_pk" PRIMARY KEY("import_id","row_number")
);
--> statement-breakpoint
CREATE TABLE "inbound_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid,
	"mapping_id" uuid,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"reference" jsonb NOT NULL,
	"state" "inbound_event_state" DEFAULT 'received' NOT NULL,
	"issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"submission_id" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "inbound_event_external_uq" UNIQUE("provider","external_id")
);
--> statement-breakpoint
CREATE TABLE "lead_source_mapping" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"page_id" text NOT NULL,
	"form_id" text NOT NULL,
	"field_map" jsonb NOT NULL,
	"offers_guide" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lead_source_mapping_form_uq" UNIQUE("provider","page_id","form_id")
);
--> statement-breakpoint
ALTER TABLE "campaign_visit" ADD CONSTRAINT "campaign_visit_campaign_fk" FOREIGN KEY ("workspace_id","campaign_id") REFERENCES "public"."campaign"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_campaign_fk" FOREIGN KEY ("workspace_id","campaign_id") REFERENCES "public"."campaign"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_row" ADD CONSTRAINT "import_row_batch_fk" FOREIGN KEY ("workspace_id","import_id") REFERENCES "public"."import_batch"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_event" ADD CONSTRAINT "inbound_event_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_event" ADD CONSTRAINT "inbound_event_mapping_id_lead_source_mapping_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "public"."lead_source_mapping"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_event" ADD CONSTRAINT "inbound_event_submission_id_submission_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submission"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_source_mapping" ADD CONSTRAINT "lead_source_mapping_campaign_fk" FOREIGN KEY ("workspace_id","campaign_id") REFERENCES "public"."campaign"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_visit_ws_day_idx" ON "campaign_visit" USING btree ("workspace_id","day");--> statement-breakpoint
CREATE INDEX "import_batch_ws_created_idx" ON "import_batch" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "import_row_state_idx" ON "import_row" USING btree ("import_id","state","row_number");--> statement-breakpoint
CREATE INDEX "inbound_event_ws_state_idx" ON "inbound_event" USING btree ("workspace_id","state");--> statement-breakpoint
CREATE INDEX "activity_ws_time_idx" ON "activity" USING btree ("workspace_id","occurred_at");