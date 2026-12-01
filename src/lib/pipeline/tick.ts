import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { campaigns, CampaignStage, CampaignStatus } from "@/db/schema";
import {
  CompanyFitEvaluator,
  runCompanyFitTick,
} from "@/lib/pipeline/company-fit";
import { runPostChecksTick } from "@/lib/pipeline/post-checks";
import { runPreprocessing } from "@/lib/pipeline/preprocess";
import { runTitleFitTick, TitleFitEvaluator } from "@/lib/pipeline/title-fit";

export interface TickEvaluators {
  companyFit?: CompanyFitEvaluator;
  titleFit?: TitleFitEvaluator;
}

export interface CampaignProgress {
  campaignId: string;
  name: string;
  status: CampaignStatus;
  stage: CampaignStage;
  error: string | null;
  counts: {
    totalImported: number;
    droppedBlankEmail: number;
    droppedMalformedEmail: number;
    droppedDuplicateEmail: number;
    remainingAfterPreprocessing: number;
    companyFit: number;
    companyNoFit: number;
    titleFit: number;
    titleNoFit: number;
    droppedPersonalEmail: number;
    droppedDomainMismatch: number;
    qualified: number;
    pending: number;
    uniqueCompaniesTotal: number;
    uniqueCompaniesScored: number;
    uniqueTitlesTotal: number;
    uniqueTitlesScored: number;
    importErrors: number;
  };
}

export async function getCampaignProgress(
  campaignId: string
): Promise<CampaignProgress | null> {
  const db = getDb();

  const [campaign] = await db
    .select()
    .from(campaigns)
    .where(eq(campaigns.id, campaignId));

  if (!campaign) return null;

  const [leadCountsRes, companyCountsRes, titleCountsRes, importErrRes] =
    await Promise.all([
      db.execute<{
        total_imported: string;
        blank_email: string;
        malformed_email: string;
        duplicate_email: string;
        company_no_fit: string;
        title_no_fit: string;
        personal_email: string;
        domain_mismatch: string;
        company_fit: string;
        title_fit: string;
        qualified: string;
        pending: string;
      }>(sql`
        SELECT
          count(*)::text AS total_imported,
          count(*) FILTER (WHERE drop_reason = 'blank_email')::text AS blank_email,
          count(*) FILTER (WHERE drop_reason = 'malformed_email')::text AS malformed_email,
          count(*) FILTER (WHERE drop_reason = 'duplicate_email')::text AS duplicate_email,
          count(*) FILTER (WHERE drop_reason = 'company_no_fit')::text AS company_no_fit,
          count(*) FILTER (WHERE drop_reason = 'title_no_fit')::text AS title_no_fit,
          count(*) FILTER (WHERE drop_reason = 'personal_email')::text AS personal_email,
          count(*) FILTER (WHERE drop_reason = 'domain_mismatch')::text AS domain_mismatch,
          count(*) FILTER (WHERE company_fit = 'fit')::text AS company_fit,
          count(*) FILTER (WHERE title_fit = 'fit')::text AS title_fit,
          count(*) FILTER (WHERE status = 'qualified')::text AS qualified,
          count(*) FILTER (WHERE status = 'pending')::text AS pending
        FROM leads
        WHERE campaign_id = ${campaignId}::uuid
      `),
      db.execute<{ total: string; scored: string }>(sql`
        SELECT
          count(*)::text AS total,
          count(*) FILTER (WHERE status = 'completed')::text AS scored
        FROM company_fit_results
        WHERE campaign_id = ${campaignId}::uuid
      `),
      db.execute<{ total: string; scored: string }>(sql`
        SELECT
          count(*)::text AS total,
          count(*) FILTER (WHERE status = 'completed')::text AS scored
        FROM title_fit_results
        WHERE campaign_id = ${campaignId}::uuid
      `),
      db.execute<{ cnt: string }>(sql`
        SELECT count(*)::text AS cnt
        FROM import_errors
        WHERE campaign_id = ${campaignId}::uuid
      `),
    ]);

  const lc = leadCountsRes.rows[0];
  const cc = companyCountsRes.rows[0];
  const tc = titleCountsRes.rows[0];

  const totalImported = Number(lc?.total_imported ?? 0);
  const droppedBlankEmail = Number(lc?.blank_email ?? 0);
  const droppedMalformedEmail = Number(lc?.malformed_email ?? 0);
  const droppedDuplicateEmail = Number(lc?.duplicate_email ?? 0);

  return {
    campaignId: campaign.id,
    name: campaign.name,
    status: campaign.status,
    stage: campaign.stage,
    error: campaign.error,
    counts: {
      totalImported,
      droppedBlankEmail,
      droppedMalformedEmail,
      droppedDuplicateEmail,
      remainingAfterPreprocessing: Math.max(
        0,
        totalImported -
          droppedBlankEmail -
          droppedMalformedEmail -
          droppedDuplicateEmail
      ),
      companyFit: Number(lc?.company_fit ?? 0),
      companyNoFit: Number(lc?.company_no_fit ?? 0),
      titleFit: Number(lc?.title_fit ?? 0),
      titleNoFit: Number(lc?.title_no_fit ?? 0),
      droppedPersonalEmail: Number(lc?.personal_email ?? 0),
      droppedDomainMismatch: Number(lc?.domain_mismatch ?? 0),
      qualified: Number(lc?.qualified ?? 0),
      pending: Number(lc?.pending ?? 0),
      uniqueCompaniesTotal: Number(cc?.total ?? 0),
      uniqueCompaniesScored: Number(cc?.scored ?? 0),
      uniqueTitlesTotal: Number(tc?.total ?? 0),
      uniqueTitlesScored: Number(tc?.scored ?? 0),
      importErrors: Number(importErrRes.rows[0]?.cnt ?? 0),
    },
  };
}

export async function runCampaignTick(
  campaignId: string,
  evaluators?: TickEvaluators
): Promise<{
  progress: CampaignProgress;
  didWork: boolean;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
}> {
  const db = getDb();
  const [campaign] = await db
    .select()
    .from(campaigns)
    .where(eq(campaigns.id, campaignId));

  if (!campaign) {
    throw new Error("Campaign not found");
  }

  if (campaign.status !== "processing") {
    const progress = await getCampaignProgress(campaignId);
    if (!progress) throw new Error("Campaign not found");
    return { progress, didWork: false };
  }

  let rateLimited = false;
  let retryAfterSeconds: number | undefined;
  let didWork = true;

  try {
    if (campaign.stage === "import" || campaign.stage === "clean") {
      await runPreprocessing(campaignId);
    } else if (campaign.stage === "company_fit") {
      const stageRes = await runCompanyFitTick(
        campaignId,
        campaign.promptsUsedCompany ?? campaign.companyPrompt,
        evaluators?.companyFit
      );
      rateLimited = Boolean(stageRes.rateLimited);
      retryAfterSeconds = stageRes.retryAfterSeconds;
      didWork = stageRes.processedUnits > 0 || stageRes.stageCompleted;
    } else if (campaign.stage === "title_fit") {
      const stageRes = await runTitleFitTick(
        campaignId,
        campaign.promptsUsedTitle ?? campaign.titlePrompt,
        evaluators?.titleFit
      );
      rateLimited = Boolean(stageRes.rateLimited);
      retryAfterSeconds = stageRes.retryAfterSeconds;
      didWork = stageRes.processedUnits > 0 || stageRes.stageCompleted;
    } else if (campaign.stage === "finalize") {
      await runPostChecksTick(campaignId);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(campaigns)
      .set({
        status: "failed",
        error: message,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, campaignId));
    throw err;
  }

  const progress = await getCampaignProgress(campaignId);
  if (!progress) throw new Error("Campaign not found");
  return {
    progress,
    didWork,
    ...(rateLimited ? { rateLimited: true, retryAfterSeconds } : {}),
  };
}
