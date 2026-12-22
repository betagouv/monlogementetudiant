ALTER TABLE "contact_request" ADD COLUMN "outcome_survey_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contact_request" ADD COLUMN "student_housing_obtained" boolean;--> statement-breakpoint
ALTER TABLE "contact_request" ADD COLUMN "student_answered_at" timestamp with time zone;