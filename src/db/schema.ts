import {
  pgTable,
  uuid,
  text,
  timestamp,
  bigserial,
  integer,
  jsonb,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";

export type CampaignStatus =
  | "draft"
  | "processing"
  | "paused"
  | "completed"
  | "failed";

export type CampaignStage =
  | "import"
  | "clean"
  | "company_fit"
  | "title_fit"
  | "finalize";

export type LeadStatus = "pending" | "dropped" | "qualified";

export type DropReason =
  | "blank_email"
  | "malformed_email"
  | "duplicate_email"
  | "company_no_fit"
  | "title_no_fit"
  | "personal_email"
  | "domain_mismatch";

export type FitResult = "fit" | "no_fit";

export type WorkItemStatus = "pending" | "processing" | "completed" | "failed";

export const campaigns = pgTable("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  status: text("status").$type<CampaignStatus>().notNull().default("draft"),
  stage: text("stage").$type<CampaignStage>().notNull().default("import"),
  icpText: text("icp_text"),
  icpFileName: text("icp_file_name"),
  icpFileUrl: text("icp_file_url"),
  csvFileName: text("csv_file_name"),
  companyPrompt: text("company_prompt"),
  titlePrompt: text("title_prompt"),
  promptsUsedCompany: text("prompts_used_company"),
  promptsUsedTitle: text("prompts_used_title"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const leads = pgTable(
  "leads",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    rowIndex: integer("row_index").notNull(),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    email: text("email"),
    emailNormalized: text("email_normalized"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    title: text("title"),
    companyName: text("company_name"),
    companyDomain: text("company_domain"),
    companyKey: text("company_key"),
    industry: text("industry"),
    employeeCount: text("employee_count"),
    location: text("location"),
    description: text("description"),
    status: text("status").$type<LeadStatus>().notNull().default("pending"),
    dropReason: text("drop_reason").$type<DropReason>(),
    companyFit: text("company_fit").$type<FitResult>(),
    titleFit: text("title_fit").$type<FitResult>(),
    cleanFirstName: text("clean_first_name"),
    cleanCompanyName: text("clean_company_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("leads_campaign_status_idx").on(table.campaignId, table.status),
    index("leads_campaign_email_norm_idx").on(
      table.campaignId,
      table.emailNormalized
    ),
    index("leads_campaign_company_key_idx").on(table.campaignId, table.companyKey),
    index("leads_campaign_drop_reason_idx").on(table.campaignId, table.dropReason),
    index("leads_campaign_row_index_idx").on(table.campaignId, table.rowIndex),
    uniqueIndex("leads_campaign_row_unique_idx").on(
      table.campaignId,
      table.rowIndex
    ),
  ]
);

export const companyFitResults = pgTable(
  "company_fit_results",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    companyKey: text("company_key").notNull(),
    companyName: text("company_name"),
    companyDomain: text("company_domain"),
    industry: text("industry"),
    employeeCount: text("employee_count"),
    location: text("location"),
    description: text("description"),
    status: text("status")
      .$type<WorkItemStatus>()
      .notNull()
      .default("pending"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    fit: text("fit").$type<FitResult>(),
    reason: text("reason"),
    error: text("error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.campaignId, table.companyKey] }),
    index("company_fit_status_lease_idx").on(
      table.campaignId,
      table.status,
      table.leaseExpiresAt
    ),
  ]
);

export const titleFitResults = pgTable(
  "title_fit_results",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    normalizedTitle: text("normalized_title").notNull(),
    sampleTitle: text("sample_title"),
    status: text("status")
      .$type<WorkItemStatus>()
      .notNull()
      .default("pending"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    fit: text("fit").$type<FitResult>(),
    reason: text("reason"),
    error: text("error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.campaignId, table.normalizedTitle] }),
    index("title_fit_status_lease_idx").on(
      table.campaignId,
      table.status,
      table.leaseExpiresAt
    ),
  ]
);

export const importErrors = pgTable(
  "import_errors",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    rowIndex: integer("row_index"),
    message: text("message").notNull(),
    rawLine: text("raw_line"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("import_errors_campaign_idx").on(table.campaignId)]
);
