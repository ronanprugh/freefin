ALTER TABLE "users" ADD COLUMN "palette" text DEFAULT 'retro' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "custom_theme" jsonb;