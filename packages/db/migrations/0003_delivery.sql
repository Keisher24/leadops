ALTER TABLE "submission" ADD CONSTRAINT "submission_ws_id_uq" UNIQUE("workspace_id","id");--> statement-breakpoint
CREATE TYPE "public"."delivery_channel" AS ENUM('email');--> statement-breakpoint
CREATE TYPE "public"."delivery_status" AS ENUM('queued', 'accepted', 'delivered', 'failed', 'needs_review', 'skipped_duplicate');--> statement-breakpoint
CREATE TABLE "delivery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"artifact" text NOT NULL,
	"channel" "delivery_channel" DEFAULT 'email' NOT NULL,
	"status" "delivery_status" NOT NULL,
	"send_generation" integer DEFAULT 1 NOT NULL,
	"provider" text,
	"provider_message_id" text,
	"simulated" boolean DEFAULT false NOT NULL,
	"last_error_code" text,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_ws_id_uq" UNIQUE("workspace_id","id"),
	CONSTRAINT "delivery_submission_artifact_uq" UNIQUE("submission_id","artifact")
);
--> statement-breakpoint
ALTER TABLE "delivery" ADD CONSTRAINT "delivery_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery" ADD CONSTRAINT "delivery_lead_fk" FOREIGN KEY ("workspace_id","lead_id") REFERENCES "public"."lead"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery" ADD CONSTRAINT "delivery_contact_fk" FOREIGN KEY ("workspace_id","contact_id") REFERENCES "public"."contact"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery" ADD CONSTRAINT "delivery_submission_fk" FOREIGN KEY ("workspace_id","submission_id") REFERENCES "public"."submission"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delivery_contact_artifact_idx" ON "delivery" USING btree ("workspace_id","contact_id","artifact","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "delivery_ws_created_idx" ON "delivery" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
-- Hand-written: bounded retry generations.
ALTER TABLE "delivery" ADD CONSTRAINT "delivery_send_generation_ck" CHECK ("send_generation" BETWEEN 1 AND 100);
