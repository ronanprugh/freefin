CREATE TABLE "recurring_hidden" (
	"user_id" text NOT NULL,
	"merchant_key" text NOT NULL,
	"period" text NOT NULL,
	"cents" integer NOT NULL,
	CONSTRAINT "recurring_hidden_pk" PRIMARY KEY("user_id","merchant_key","period","cents")
);
--> statement-breakpoint
ALTER TABLE "recurring_hidden" ADD CONSTRAINT "recurring_hidden_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;