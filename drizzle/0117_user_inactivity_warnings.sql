ALTER TABLE "user" ADD COLUMN "inactivity_warning_stage" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "inactivity_warning_sent_at" timestamp with time zone;