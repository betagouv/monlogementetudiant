DROP INDEX "login_code_failure_email_created_at_idx";--> statement-breakpoint
ALTER TABLE "login_code_failure" ADD COLUMN "ip_hash" varchar(64);--> statement-breakpoint
CREATE INDEX "login_code_failure_email_ip_created_at_idx" ON "login_code_failure" USING btree ("email","ip_hash","created_at");