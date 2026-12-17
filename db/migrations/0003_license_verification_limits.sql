CREATE TABLE "license_verification_limits" (
	"source" text PRIMARY KEY NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"requests" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "license_verification_limits_window" ON "license_verification_limits" USING btree ("window_started_at");