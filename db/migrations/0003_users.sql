CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text,
	"password_hash" text,
	"replaces" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rules" DROP CONSTRAINT "rules_category_id_categories_id_fk";
--> statement-breakpoint
ALTER TABLE "splits" DROP CONSTRAINT "splits_transaction_id_transactions_id_fk";
--> statement-breakpoint
ALTER TABLE "splits" DROP CONSTRAINT "splits_category_id_categories_id_fk";
--> statement-breakpoint
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_account_id_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "transactions" DROP CONSTRAINT "transactions_category_id_categories_id_fk";
--> statement-breakpoint
DROP INDEX "accounts_name_idx";
--> statement-breakpoint
DROP INDEX "categories_name_idx";
--> statement-breakpoint
DROP INDEX "transactions_external_idx";
--> statement-breakpoint
DROP INDEX "transactions_date_idx";
--> statement-breakpoint
DROP INDEX "transactions_merchant_idx";
--> statement-breakpoint
ALTER TABLE "categories" DROP CONSTRAINT "categories_pkey";
--> statement-breakpoint
ALTER TABLE "csv_profiles" DROP CONSTRAINT "csv_profiles_pkey";
--> statement-breakpoint
ALTER TABLE "merchant_names" DROP CONSTRAINT "merchant_names_pkey";
--> statement-breakpoint
-- Everything stored so far belongs to one person, so it moves to one user.
INSERT INTO "users" ("id", "password_hash", "replaces")
SELECT 'owner', p."hash", p."replaces"
FROM (SELECT 1) AS one LEFT JOIN "owner_password" p ON p."id" = 'owner';
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "categories" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "csv_profiles" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "csv_profiles" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "merchant_names" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "merchant_names" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "rules" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "rules" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "splits" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "splits" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "undo_log" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "undo_log" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "user_id" text DEFAULT 'owner' NOT NULL;
--> statement-breakpoint
ALTER TABLE "uploads" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_pk" PRIMARY KEY("user_id","id");
--> statement-breakpoint
ALTER TABLE "csv_profiles" ADD CONSTRAINT "csv_profiles_user_id_pk" PRIMARY KEY("user_id","signature");
--> statement-breakpoint
ALTER TABLE "merchant_names" ADD CONSTRAINT "merchant_names_user_id_pk" PRIMARY KEY("user_id","merchant_key");
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_key" UNIQUE("user_id","id");
--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_key" UNIQUE("user_id","id");
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "csv_profiles" ADD CONSTRAINT "csv_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "merchant_names" ADD CONSTRAINT "merchant_names_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "rules" ADD CONSTRAINT "rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "rules" ADD CONSTRAINT "rules_category_fk" FOREIGN KEY ("user_id","category_id") REFERENCES "public"."categories"("user_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "splits" ADD CONSTRAINT "splits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "splits" ADD CONSTRAINT "splits_transaction_fk" FOREIGN KEY ("user_id","transaction_id") REFERENCES "public"."transactions"("user_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "splits" ADD CONSTRAINT "splits_category_fk" FOREIGN KEY ("user_id","category_id") REFERENCES "public"."categories"("user_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."accounts"("user_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_fk" FOREIGN KEY ("user_id","category_id") REFERENCES "public"."categories"("user_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "undo_log" ADD CONSTRAINT "undo_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_idx" ON "users" USING btree (lower("username"));
--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_name_idx" ON "accounts" USING btree ("user_id","name");
--> statement-breakpoint
CREATE UNIQUE INDEX "categories_name_idx" ON "categories" USING btree ("user_id","name");
--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_external_idx" ON "transactions" USING btree ("user_id","external_id");
--> statement-breakpoint
CREATE INDEX "transactions_date_idx" ON "transactions" USING btree ("user_id","date");
--> statement-breakpoint
CREATE INDEX "transactions_merchant_idx" ON "transactions" USING btree ("user_id","merchant_key");
