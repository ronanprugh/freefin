ALTER TABLE "accounts" ADD COLUMN "kind" text DEFAULT 'bank' NOT NULL;
--> statement-breakpoint
UPDATE "accounts" a SET "kind" = 'investment' WHERE EXISTS (
  SELECT 1 FROM "transactions" t
  WHERE t."account_id" = a."id" AND lower(t."bank_category") IN ('buy', 'sell', 'dividend')
);
--> statement-breakpoint
INSERT INTO "categories" ("user_id", "id", "name", "kind", "sort", "system")
SELECT u."id", c.* FROM "users" u CROSS JOIN (VALUES
  ('transfer', 'Transfer', 'transfer', 210, true),
  ('investment-activity', 'Investment activity', 'transfer', 212, true),
  ('investment-income', 'Investment income', 'transfer', 214, true)
) AS c
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE "categories" SET "system" = true WHERE "id" = 'transfer';
