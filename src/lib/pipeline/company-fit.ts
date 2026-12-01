import { and, eq, inArray, sql } from "drizzle-orm";
import pLimit from "p-limit";
import { getDb, withPoolTx } from "@/db/client";
import { companyFitResults } from "@/db/schema";
import { getEnvConfig } from "@/lib/env";
import {
  CompanyCandidate,
  evaluateCompanyFitBatch,
  RateLimitError,
} from "@/lib/llm/client";
import { DEFAULT_COMPANY_PROMPT } from "@/lib/llm/prompts";
import { FitDecision } from "@/lib/llm/schemas";

export type CompanyFitEvaluator = (
  companies: CompanyCandidate[],
  prompt: string
) => Promise<Map<string, FitDecision>>;

type ClaimedCompanyRow = {
  company_key: string;
  company_name: string | null;
  company_domain: string | null;
  industry: string | null;
  employee_count: string | null;
  location: string | null;
  description: string | null;
  attempts: number;
};

export interface StageTickResult {
  processedUnits: number;
  stageCompleted: boolean;
  waitingOnConcurrentWorkers: boolean;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
}

type PoolTx = Parameters<Parameters<typeof withPoolTx>[0]>[0];

/**
 * Drops blank titles on pending company-fit leads and seeds title_fit_results
 * for all distinct normalized non-blank titles.
 */
export async function seedTitleFitWorkItems(
  tx: PoolTx,
  campaignId: string
): Promise<void> {
  // Blank titles are treated as no_fit
  await tx.execute(sql`
    UPDATE leads
    SET title_fit = 'no_fit',
        status = 'dropped',
        drop_reason = 'title_no_fit'
    WHERE campaign_id = ${campaignId}::uuid
      AND status = 'pending'
      AND company_fit = 'fit'
      AND (title IS NULL OR btrim(title) = '')
  `);

  // Seed unique normalized titles for remaining company-fit leads
  await tx.execute(sql`
    INSERT INTO title_fit_results (
      campaign_id,
      normalized_title,
      sample_title,
      status
    )
    SELECT DISTINCT ON (lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g')))
      campaign_id,
      lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g')) AS normalized_title,
      btrim(title) AS sample_title,
      'pending'
    FROM leads
    WHERE campaign_id = ${campaignId}::uuid
      AND status = 'pending'
      AND company_fit = 'fit'
      AND title IS NOT NULL
      AND btrim(title) <> ''
    ORDER BY lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g')), row_index ASC
    ON CONFLICT (campaign_id, normalized_title) DO NOTHING
  `);
}

export async function runCompanyFitTick(
  campaignId: string,
  companyPrompt: string | null,
  evaluator: CompanyFitEvaluator = evaluateCompanyFitBatch
): Promise<StageTickResult> {
  const db = getDb();
  const env = getEnvConfig();
  const maxClaim = env.companyBatchSize * env.llmConcurrency;
  const leaseSeconds = env.tickLeaseSeconds;

  const claimed = await withPoolTx(async (tx) => {
    const res = await tx.execute<ClaimedCompanyRow>(sql`
      WITH to_claim AS (
        SELECT company_key
        FROM company_fit_results
        WHERE campaign_id = ${campaignId}::uuid
          AND (
            status = 'pending'
            OR (status = 'processing' AND lease_expires_at < NOW())
          )
        ORDER BY company_key ASC
        LIMIT ${maxClaim}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE company_fit_results c
      SET status = 'processing',
          lease_expires_at = NOW() + make_interval(secs => ${leaseSeconds}),
          attempts = c.attempts + 1,
          updated_at = NOW()
      FROM to_claim
      WHERE c.campaign_id = ${campaignId}::uuid
        AND c.company_key = to_claim.company_key
      RETURNING c.company_key, c.company_name, c.company_domain, c.industry, c.employee_count, c.location, c.description, c.attempts
    `);
    return res.rows;
  });

  if (claimed.length === 0) {
    // Check if any items are still pending or in-flight
    const remainingRes = await db.execute<{ cnt: string; failed_cnt: string }>(sql`
      SELECT
        count(*) FILTER (WHERE status IN ('pending', 'processing'))::text AS cnt,
        count(*) FILTER (WHERE status = 'failed')::text AS failed_cnt
      FROM company_fit_results
      WHERE campaign_id = ${campaignId}::uuid
    `);

    const activeCount = Number(remainingRes.rows[0]?.cnt ?? 0);
    const failedCount = Number(remainingRes.rows[0]?.failed_cnt ?? 0);

    if (activeCount > 0) {
      return {
        processedUnits: 0,
        stageCompleted: false,
        waitingOnConcurrentWorkers: true,
      };
    }

    if (failedCount > 0) {
      throw new Error(
        `${failedCount} company batch item(s) permanently failed during classification.`
      );
    }

    // All unique companies are scored: bulk-apply to leads, handle blank titles, seed title_fit_results, advance stage
    await withPoolTx(async (tx) => {
      await tx.execute(sql`
        UPDATE leads l
        SET company_fit = c.fit,
            status = CASE WHEN c.fit = 'no_fit' THEN 'dropped' ELSE l.status END,
            drop_reason = CASE WHEN c.fit = 'no_fit' THEN 'company_no_fit' ELSE l.drop_reason END
        FROM company_fit_results c
        WHERE l.campaign_id = ${campaignId}::uuid
          AND l.status = 'pending'
          AND l.company_key = c.company_key
          AND c.campaign_id = ${campaignId}::uuid
          AND c.fit IS NOT NULL
      `);

      await seedTitleFitWorkItems(tx, campaignId);

      await tx.execute(sql`
        UPDATE campaigns
        SET stage = 'title_fit',
            updated_at = NOW()
        WHERE id = ${campaignId}::uuid
      `);
    });

    return {
      processedUnits: 0,
      stageCompleted: true,
      waitingOnConcurrentWorkers: false,
    };
  }

  // Split claimed rows into batches and score concurrently
  const prompt = companyPrompt?.trim() || DEFAULT_COMPANY_PROMPT;
  const batches: ClaimedCompanyRow[][] = [];
  for (let i = 0; i < claimed.length; i += env.companyBatchSize) {
    batches.push(claimed.slice(i, i + env.companyBatchSize));
  }

  const limit = pLimit(env.llmConcurrency);
  let processedUnits = 0;
  let rateLimitedSeconds: number | null = null;
  let fatalError: unknown = null;

  await Promise.all(
    batches.map((batch) =>
      limit(async () => {
        const candidates: CompanyCandidate[] = batch.map((row) => ({
          id: row.company_key,
          companyName: row.company_name,
          companyDomain: row.company_domain,
          industry: row.industry,
          employeeCount: row.employee_count,
          location: row.location,
          description: row.description,
        }));

        try {
          const decisionMap = await evaluator(candidates, prompt);
          const updates: { company_key: string; fit: string; reason: string }[] = [];

          for (const row of batch) {
            const decision = decisionMap.get(row.company_key);
            if (!decision) {
              throw new Error(`Missing decision for ${row.company_key}`);
            }
            updates.push({
              company_key: row.company_key,
              fit: decision.fit,
              reason: decision.reason,
            });
          }

          await db.execute(sql`
            UPDATE company_fit_results AS c
            SET status = 'completed',
                fit = v.fit,
                reason = v.reason,
                lease_expires_at = NULL,
                error = NULL,
                updated_at = NOW()
            FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb)
              AS v(company_key text, fit text, reason text)
            WHERE c.campaign_id = ${campaignId}::uuid
              AND c.company_key = v.company_key
          `);

          processedUnits += batch.length;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);

          if (err instanceof RateLimitError) {
            // Re-queue without penalizing attempts on rate limits
            await db
              .update(companyFitResults)
              .set({
                status: "pending",
                leaseExpiresAt: null,
                attempts: sql`GREATEST(0, ${companyFitResults.attempts} - 1)`,
                error: null,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(companyFitResults.campaignId, campaignId),
                  inArray(
                    companyFitResults.companyKey,
                    batch.map((r) => r.company_key)
                  )
                )
              );
            rateLimitedSeconds = Math.max(
              rateLimitedSeconds ?? 0,
              err.retryAfterSeconds
            );
            return;
          }

          const maxAttempts = 5;
          const retryKeys = batch
            .filter((r) => r.attempts < maxAttempts)
            .map((r) => r.company_key);
          const failedKeys = batch
            .filter((r) => r.attempts >= maxAttempts)
            .map((r) => r.company_key);

          if (retryKeys.length > 0) {
            await db
              .update(companyFitResults)
              .set({
                status: "pending",
                leaseExpiresAt: null,
                error: message,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(companyFitResults.campaignId, campaignId),
                  inArray(companyFitResults.companyKey, retryKeys)
                )
              );
          }
          if (failedKeys.length > 0) {
            await db
              .update(companyFitResults)
              .set({
                status: "failed",
                leaseExpiresAt: null,
                error: message,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(companyFitResults.campaignId, campaignId),
                  inArray(companyFitResults.companyKey, failedKeys)
                )
              );
          }
          fatalError = err;
        }
      })
    )
  );

  if (fatalError) {
    throw fatalError;
  }

  return {
    processedUnits,
    stageCompleted: false,
    waitingOnConcurrentWorkers: false,
    ...(rateLimitedSeconds !== null
      ? { rateLimited: true, retryAfterSeconds: rateLimitedSeconds }
      : {}),
  };
}
