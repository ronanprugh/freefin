DROP INDEX "transactions_external_idx";--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "nickname" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "bank" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "mask" text;--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_external_idx" ON "transactions" USING btree ("user_id","account_id","external_id");--> statement-breakpoint
UPDATE "accounts" a SET "bank" = l."name", "mask" = b."mask" FROM "bank_accounts" b JOIN "bank_links" l ON l."id" = b."link_id" WHERE b."account_id" = a."id";
