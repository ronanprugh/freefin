CREATE TABLE "holdings" (
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"security_id" text NOT NULL,
	"name" text NOT NULL,
	"ticker" text,
	"cash" boolean DEFAULT false NOT NULL,
	"quantity" double precision NOT NULL,
	"price" double precision NOT NULL,
	"cents" bigint NOT NULL,
	"cost_cents" bigint,
	"day" date NOT NULL,
	CONSTRAINT "holdings_pk" PRIMARY KEY("user_id","account_id","security_id")
);
--> statement-breakpoint
ALTER TABLE "holdings" ADD CONSTRAINT "holdings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holdings" ADD CONSTRAINT "holdings_account_fk" FOREIGN KEY ("user_id","account_id") REFERENCES "public"."accounts"("user_id","id") ON DELETE cascade ON UPDATE no action;