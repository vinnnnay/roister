import { eq, sql } from "drizzle-orm";
import pLimit from "p-limit";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { campaigns, FitResult } from "@/db/schema";
import { getEnvConfig } from "@/lib/env";
import {
  CompanyCandidate,
  evaluateCompanyFitBatch,
  evaluateTitleFitBatch,
  RateLimitError,
  TitleCandidate,
} from "@/lib/llm/client";
import { FitDecision } from "@/lib/llm/schemas";
import {
  checkPromptLabRateLimit,
  compareFitResults,
  CurrentFitEntry,
} from "@/lib/pipeline/prompt-lab";

const testPromptSchema = z.object({
  type: z.enum(["company", "title"]),
  prompt: z.string().trim().min(10, "Prompt must be at least 10 characters"),
  sampleSize: z.number().int().min(1).max(100).optional().default(50),
});

type SampledCompanyRow = {
  company_key: string;
  company_name: string | null;
  company_domain: string | null;
  industry: string | null;
  employee_count: string | null;
  location: string | null;
  description: string | null;
  fit: FitResult;
  reason: string | null;
};

type SampledTitleRow = {
  normalized_title: string;
  sample_title: string | null;
  fit: FitResult;
  reason: string | null;
};

async function runChunked<T, R>(
  items: T[],
  batchSize: number,
  concurrency: number,
  worker: (batch: T[]) => Promise<Map<string, R>>
): Promise<Map<string, R>> {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    batches.push(items.slice(i, i + batchSize));
  }
  const limit = pLimit(concurrency);
  const maps = await Promise.all(
    batches.map((batch) => limit(() => worker(batch)))
  );
  const merged = new Map<string, R>();
  for (const map of maps) {
    for (const [k, v] of map.entries()) {
      merged.set(k, v);
    }
  }
  return merged;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body: unknown = await request.json();
    const parsed = testPromptSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400 }
      );
    }

    const db = getDb();
    const [campaign] = await db
      .select({
        id: campaigns.id,
        status: campaigns.status,
      })
      .from(campaigns)
      .where(eq(campaigns.id, id));

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    if (campaign.status === "processing") {
      return NextResponse.json(
        { error: "Cannot test prompts while the campaign is processing." },
        { status: 409 }
      );
    }

    const rateCheck = checkPromptLabRateLimit(id);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Prompt Lab rate limit reached for this campaign. Try again in ${rateCheck.retryAfterSeconds}s.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
        }
      );
    }

    const { type, prompt, sampleSize } = parsed.data;
    const env = getEnvConfig();

    if (type === "company") {
      const sampled = await db.execute<SampledCompanyRow>(sql`
        SELECT
          company_key,
          company_name,
          company_domain,
          industry,
          employee_count,
          location,
          description,
          fit,
          reason
        FROM company_fit_results
        WHERE campaign_id = ${id}::uuid
          AND status = 'completed'
          AND fit IS NOT NULL
        ORDER BY random()
        LIMIT ${sampleSize}
      `);

      if (sampled.rows.length === 0) {
        return NextResponse.json(
          {
            error:
              "No scored companies found yet. Run qualification first to test company prompts on a sample.",
          },
          { status: 400 }
        );
      }

      const candidates: CompanyCandidate[] = sampled.rows.map((row) => ({
        id: row.company_key,
        companyName: row.company_name,
        companyDomain: row.company_domain,
        industry: row.industry,
        employeeCount: row.employee_count,
        location: row.location,
        description: row.description,
      }));

      const current: CurrentFitEntry[] = sampled.rows.map((row) => ({
        id: row.company_key,
        label: row.company_name || row.company_domain || row.company_key,
        subtitle: [row.company_domain, row.industry].filter(Boolean).join(" · ") || null,
        fit: row.fit,
        reason: row.reason,
      }));

      const draftDecisions = await runChunked<CompanyCandidate, FitDecision>(
        candidates,
        env.companyBatchSize,
        env.llmConcurrency,
        (batch) => evaluateCompanyFitBatch(batch, prompt)
      );

      const comparison = compareFitResults(current, draftDecisions);
      return NextResponse.json(comparison);
    }

    // type === "title": sample unique normalized titles only from leads that passed company fit
    const sampled = await db.execute<SampledTitleRow>(sql`
      SELECT
        t.normalized_title,
        t.sample_title,
        t.fit,
        t.reason
      FROM title_fit_results t
      WHERE t.campaign_id = ${id}::uuid
        AND t.status = 'completed'
        AND t.fit IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM leads l
          WHERE l.campaign_id = t.campaign_id
            AND l.company_fit = 'fit'
            AND l.title IS NOT NULL
            AND btrim(l.title) <> ''
            AND lower(regexp_replace(btrim(l.title), '[[:space:]]+', ' ', 'g')) = t.normalized_title
        )
      ORDER BY random()
      LIMIT ${sampleSize}
    `);

    if (sampled.rows.length === 0) {
      return NextResponse.json(
        {
          error:
            "No scored titles on company-fit leads found yet. Run qualification through title fit first.",
        },
        { status: 400 }
      );
    }

    const candidates: TitleCandidate[] = sampled.rows.map((row) => ({
      id: row.normalized_title,
      title: row.sample_title ?? row.normalized_title,
    }));

    const current: CurrentFitEntry[] = sampled.rows.map((row) => ({
      id: row.normalized_title,
      label: row.sample_title ?? row.normalized_title,
      subtitle: null,
      fit: row.fit,
      reason: row.reason,
    }));

    const draftDecisions = await runChunked<TitleCandidate, FitDecision>(
      candidates,
      env.titleBatchSize,
      env.llmConcurrency,
      (batch) => evaluateTitleFitBatch(batch, prompt)
    );

    const comparison = compareFitResults(current, draftDecisions);
    return NextResponse.json(comparison);
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json(
        {
          error: `LLM rate limit reached. Please retry in ${err.retryAfterSeconds}s.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(err.retryAfterSeconds) },
        }
      );
    }

    console.error("POST /api/campaigns/[id]/prompts/test failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Prompt test failed" },
      { status: 500 }
    );
  }
}
