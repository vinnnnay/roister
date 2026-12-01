import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, withPoolTx } from "@/db/client";
import { campaigns, companyFitResults, titleFitResults } from "@/db/schema";
import {
  DEFAULT_COMPANY_PROMPT,
  DEFAULT_TITLE_PROMPT,
} from "@/lib/llm/prompts";
import { seedTitleFitWorkItems } from "@/lib/pipeline/company-fit";
import {
  runPreprocessing,
  seedCompanyFitWorkItems,
} from "@/lib/pipeline/preprocess";
import { getCampaignProgress } from "@/lib/pipeline/tick";

const startPayloadSchema = z
  .object({
    rerun: z.boolean().optional(),
    fromStage: z.enum(["clean", "company_fit", "title_fit"]).optional(),
  })
  .optional();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    let rerun = false;
    let fromStage: "clean" | "company_fit" | "title_fit" = "clean";

    try {
      const raw: unknown = await request.json();
      const parsed = startPayloadSchema.safeParse(raw);
      if (parsed.success && parsed.data) {
        rerun = Boolean(parsed.data.rerun);
        if (parsed.data.fromStage) {
          fromStage = parsed.data.fromStage;
        }
      }
    } catch {
      // Optional JSON body
    }

    const db = getDb();
    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, id));

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const companyPrompt =
      campaign.companyPrompt?.trim() || DEFAULT_COMPANY_PROMPT;
    const titlePrompt = campaign.titlePrompt?.trim() || DEFAULT_TITLE_PROMPT;

    if (rerun) {
      if (fromStage === "title_fit") {
        await withPoolTx(async (tx) => {
          await tx
            .delete(titleFitResults)
            .where(eq(titleFitResults.campaignId, id));
          await tx.execute(sql`
            UPDATE leads
            SET status = 'pending',
                drop_reason = NULL,
                title_fit = NULL,
                clean_first_name = NULL,
                clean_company_name = NULL
            WHERE campaign_id = ${id}::uuid
              AND company_fit = 'fit'
          `);
          await seedTitleFitWorkItems(tx, id);
          await tx
            .update(campaigns)
            .set({
              status: "processing",
              stage: "title_fit",
              error: null,
              promptsUsedCompany:
                campaign.promptsUsedCompany ?? companyPrompt,
              promptsUsedTitle: titlePrompt,
              updatedAt: new Date(),
            })
            .where(eq(campaigns.id, id));
        });
      } else if (fromStage === "company_fit") {
        await withPoolTx(async (tx) => {
          await tx
            .delete(companyFitResults)
            .where(eq(companyFitResults.campaignId, id));
          await tx
            .delete(titleFitResults)
            .where(eq(titleFitResults.campaignId, id));
          await tx.execute(sql`
            UPDATE leads
            SET status = 'pending',
                drop_reason = NULL,
                company_fit = NULL,
                title_fit = NULL,
                clean_first_name = NULL,
                clean_company_name = NULL
            WHERE campaign_id = ${id}::uuid
              AND (
                drop_reason IS NULL
                OR drop_reason NOT IN ('blank_email', 'malformed_email', 'duplicate_email')
              )
          `);
          await seedCompanyFitWorkItems(tx, id);
          await tx
            .update(campaigns)
            .set({
              status: "processing",
              stage: "company_fit",
              error: null,
              promptsUsedCompany: companyPrompt,
              promptsUsedTitle: titlePrompt,
              updatedAt: new Date(),
            })
            .where(eq(campaigns.id, id));
        });
      } else {
        await withPoolTx(async (tx) => {
          await tx
            .delete(companyFitResults)
            .where(eq(companyFitResults.campaignId, id));
          await tx
            .delete(titleFitResults)
            .where(eq(titleFitResults.campaignId, id));
          await tx.execute(sql`
            UPDATE leads
            SET status = 'pending',
                drop_reason = NULL,
                company_fit = NULL,
                title_fit = NULL,
                clean_first_name = NULL,
                clean_company_name = NULL
            WHERE campaign_id = ${id}::uuid
          `);
          await tx
            .update(campaigns)
            .set({
              status: "processing",
              stage: "clean",
              error: null,
              promptsUsedCompany: companyPrompt,
              promptsUsedTitle: titlePrompt,
              updatedAt: new Date(),
            })
            .where(eq(campaigns.id, id));
        });
      }
    } else {
      await withPoolTx(async (tx) => {
        // Reclaim any in-flight/failed work items from an interrupted run so resumption is immediate
        await tx.execute(sql`
          UPDATE company_fit_results
          SET status = 'pending', lease_expires_at = NULL, attempts = 0, error = NULL
          WHERE campaign_id = ${id}::uuid AND status IN ('processing', 'failed')
        `);
        await tx.execute(sql`
          UPDATE title_fit_results
          SET status = 'pending', lease_expires_at = NULL, attempts = 0, error = NULL
          WHERE campaign_id = ${id}::uuid AND status IN ('processing', 'failed')
        `);
        await tx
          .update(campaigns)
          .set({
            status: "processing",
            error: null,
            promptsUsedCompany: campaign.promptsUsedCompany ?? companyPrompt,
            promptsUsedTitle: campaign.promptsUsedTitle ?? titlePrompt,
            updatedAt: new Date(),
          })
          .where(eq(campaigns.id, id));
      });
    }

    if (
      (rerun && fromStage === "clean") ||
      (!rerun && (campaign.stage === "import" || campaign.stage === "clean"))
    ) {
      await runPreprocessing(id);
    }

    const progress = await getCampaignProgress(id);
    return NextResponse.json({ progress });
  } catch (err) {
    console.error("POST /api/campaigns/[id]/start failed:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to start campaign",
      },
      { status: 500 }
    );
  }
}
