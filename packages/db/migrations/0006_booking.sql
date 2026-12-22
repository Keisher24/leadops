CREATE TABLE "booking" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"lead_version" integer NOT NULL,
	"provider_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"time_zone" text NOT NULL,
	"confirmation" text DEFAULT 'queued' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_provider_id_unique" UNIQUE("provider_id"),
	CONSTRAINT "booking_slot" UNIQUE("workspace_id","starts_at"),
	CONSTRAINT "booking_request" UNIQUE("workspace_id","lead_id","lead_version")
);
--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_workspace_id_lead_id_lead_workspace_id_id_fk" FOREIGN KEY ("workspace_id","lead_id") REFERENCES "public"."lead"("workspace_id","id") ON DELETE cascade ON UPDATE no action;