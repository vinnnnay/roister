CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"stage" text DEFAULT 'import' NOT NULL,
	"icp_text" text,
	"icp_file_name" text,
	"icp_file_url" text,
	"csv_file_name" text,
	"company_prompt" text,
	"title_prompt" text,
	"prompts_used_company" text,
	"prompts_used_title" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "company_fit_results" (
	"campaign_id" uuid NOT NULL,
	"company_key" text NOT NULL,
	"company_name" text,
	"company_domain" text,
	"industry" text,
	"employee_count" text,
	"location" text,
	"description" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"lease_expires_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"fit" text,
	"reason" text,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_fit_results_campaign_id_company_key_pk" PRIMARY KEY("campaign_id","company_key")
);
--> statement-breakpoint
CREATE TABLE "import_errors" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"row_index" integer,
	"message" text NOT NULL,
	"raw_line" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"row_index" integer NOT NULL,
	"raw" jsonb NOT NULL,
	"email" text,
	"email_normalized" text,
	"first_name" text,
	"last_name" text,
	"title" text,
	"company_name" text,
	"company_domain" text,
	"company_key" text,
	"industry" text,
	"employee_count" text,
	"location" text,
	"description" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"drop_reason" text,
	"company_fit" text,
	"title_fit" text,
	"clean_first_name" text,
	"clean_company_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "title_fit_results" (
	"campaign_id" uuid NOT NULL,
	"normalized_title" text NOT NULL,
	"sample_title" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"lease_expires_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"fit" text,
	"reason" text,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "title_fit_results_campaign_id_normalized_title_pk" PRIMARY KEY("campaign_id","normalized_title")
);
--> statement-breakpoint
ALTER TABLE "company_fit_results" ADD CONSTRAINT "company_fit_results_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_errors" ADD CONSTRAINT "import_errors_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_fit_results" ADD CONSTRAINT "title_fit_results_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_fit_status_lease_idx" ON "company_fit_results" USING btree ("campaign_id","status","lease_expires_at");--> statement-breakpoint
CREATE INDEX "import_errors_campaign_idx" ON "import_errors" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "leads_campaign_status_idx" ON "leads" USING btree ("campaign_id","status");--> statement-breakpoint
CREATE INDEX "leads_campaign_email_norm_idx" ON "leads" USING btree ("campaign_id","email_normalized");--> statement-breakpoint
CREATE INDEX "leads_campaign_company_key_idx" ON "leads" USING btree ("campaign_id","company_key");--> statement-breakpoint
CREATE INDEX "leads_campaign_drop_reason_idx" ON "leads" USING btree ("campaign_id","drop_reason");--> statement-breakpoint
CREATE INDEX "leads_campaign_row_index_idx" ON "leads" USING btree ("campaign_id","row_index");--> statement-breakpoint
CREATE UNIQUE INDEX "leads_campaign_row_unique_idx" ON "leads" USING btree ("campaign_id","row_index");--> statement-breakpoint
CREATE INDEX "title_fit_status_lease_idx" ON "title_fit_results" USING btree ("campaign_id","status","lease_expires_at");