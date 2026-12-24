CREATE TABLE "social_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"network" text NOT NULL,
	"handle" text NOT NULL,
	"business_name" text NOT NULL,
	"is_own" boolean DEFAULT false NOT NULL,
	"next_check_at" text NOT NULL,
	"last_checked_at" text,
	"last_error" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_posts" (
	"account_id" text NOT NULL,
	"post_id" text NOT NULL,
	"url" text,
	"kind" text,
	"published_at" text,
	"text" text,
	"likes" integer,
	"comments" integer,
	"shares" integer,
	"plays" integer,
	"first_seen_at" text NOT NULL,
	"last_seen_at" text NOT NULL,
	CONSTRAINT "social_posts_account_id_post_id_pk" PRIMARY KEY("account_id","post_id")
);
--> statement-breakpoint
CREATE TABLE "social_snapshots" (
	"account_id" text NOT NULL,
	"captured_on" text NOT NULL,
	"followers" integer,
	"posts_count" integer,
	CONSTRAINT "social_snapshots_account_id_captured_on_pk" PRIMARY KEY("account_id","captured_on")
);
--> statement-breakpoint
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_account_id_social_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."social_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_snapshots" ADD CONSTRAINT "social_snapshots_account_id_social_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."social_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_accounts_project_network_handle_idx" ON "social_accounts" USING btree ("project_id","network","handle");--> statement-breakpoint
CREATE INDEX "social_accounts_due_idx" ON "social_accounts" USING btree ("next_check_at");