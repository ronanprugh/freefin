CREATE TABLE "owner_password" (
	"id" text PRIMARY KEY NOT NULL,
	"hash" text NOT NULL,
	"replaces" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "password_version" text DEFAULT '' NOT NULL;