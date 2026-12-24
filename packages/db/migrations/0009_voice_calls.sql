CREATE TABLE "voice_call" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"outcome" text,
	"to_phone" text NOT NULL,
	"scenario" text,
	"practice" boolean DEFAULT false NOT NULL,
	"provider" text,
	"provider_call_id" text,
	"simulated" boolean DEFAULT false NOT NULL,
	"requested_by" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"scheduled_for" timestamp with time zone,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"duration_seconds" integer,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "voice_call_ws_id_uq" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "voice_call_event" (
	"workspace_id" uuid NOT NULL,
	"call_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"kind" text NOT NULL,
	"at_second" integer DEFAULT 0 NOT NULL,
	"text" text,
	"tool_id" text,
	"tool" text,
	"args" jsonb,
	"result" jsonb,
	CONSTRAINT "voice_call_event_pk" PRIMARY KEY("call_id","seq"),
	CONSTRAINT "voice_call_event_tool_uq" UNIQUE("call_id","tool_id")
);
--> statement-breakpoint
ALTER TABLE "voice_call" ADD CONSTRAINT "voice_call_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_call" ADD CONSTRAINT "voice_call_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_call" ADD CONSTRAINT "voice_call_lead_fk" FOREIGN KEY ("workspace_id","lead_id") REFERENCES "public"."lead"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_call_event" ADD CONSTRAINT "voice_call_event_call_fk" FOREIGN KEY ("workspace_id","call_id") REFERENCES "public"."voice_call"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "voice_call_open_uq" ON "voice_call" USING btree ("workspace_id","lead_id") WHERE "voice_call"."status" in ('requested', 'approved', 'in_progress', 'needs_review');--> statement-breakpoint
CREATE INDEX "voice_call_ws_created_idx" ON "voice_call" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "voice_call_lead_idx" ON "voice_call" USING btree ("workspace_id","lead_id","created_at" DESC NULLS LAST);