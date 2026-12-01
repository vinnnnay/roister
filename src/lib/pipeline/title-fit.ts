import { and, eq, inArray, sql } from "drizzle-orm";
import pLimit from "p-limit";
import { getDb, withPoolTx } from "@/db/client";
import { titleFitResults } from "@/db/schema";
import { getEnvConfig } from "@/lib/env";
import {
  evaluateTitleFitBatch,
  RateLimitError,
  TitleCandidate,
} from "@/lib/llm/client";
import { DEFAULT_TITLE_PROMPT } from "@/lib/llm/prompts";
import { FitDecision } from "@/lib/llm/schemas";
import { StageTickResult } from "@/lib/pipeline/company-fit";

export type TitleFitEvaluator = (
  titles: TitleCandidate[],
  prompt: string
) => Promise<Map<string, FitDecision>>;

type ClaimedTitleRow = {
  normalized_title: string;
  sample_title: string | null;
  attempts: number;
};

export async function runTitleFitTick(
  campaignId: string,
  titlePrompt: string | null,
  evaluator: TitleFitEvaluator = evaluateTitleFitBatch
): Promise<StageTickResult> {
  const db = getDb();
  const env = getEnvConfig();
  const maxClaim = env.titleBatchSize * env.llmConcurrency;
  const leaseSeconds = env.tickLeaseSeconds;

  const claimed = await withPoolTx(async (tx) => {
    const res = await tx.execute<ClaimedTitleRow>(sql`
      WITH to_claim AS (
        SELECT normalized_title
        FROM title_fit_results
        WHERE campaign_id = ${campaignId}::uuid
          AND (
            status = 'pending'
            OR (status = 'processing' AND lease_expires_at < NOW())
          )
        ORDER BY normalized_title ASC
        LIMIT ${maxClaim}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE title_fit_results t
      SET status = 'processing',
          lease_expires_at = NOW() + make_interval(secs => ${leaseSeconds}),
          attempts = t.attempts + 1,
          updated_at = NOW()
      FROM to_claim
      WHERE t.campaign_id = ${campaignId}::uuid
        AND t.normalized_title = to_claim.normalized_title
      RETURNING t.normalized_title, t.sample_title, t.attempts
    `);
    return res.rows;
  });

  if (claimed.length === 0) {
    const remainingRes = await db.execute<{ cnt: string; failed_cnt: string }>(sql`
      SELECT
        count(*) FILTER (WHERE status IN ('pending', 'processing'))::text AS cnt,
        count(*) FILTER (WHERE status = 'failed')::text AS failed_cnt
      FROM title_fit_results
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
        `${failedCount} title batch item(s) permanently failed during classification.`
      );
    }

    await withPoolTx(async (tx) => {
      await tx.execute(sql`
        UPDATE leads l
        SET title_fit = t.fit,
            status = CASE WHEN t.fit = 'no_fit' THEN 'dropped' ELSE l.status END,
            drop_reason = CASE WHEN t.fit = 'no_fit' THEN 'title_no_fit' ELSE l.drop_reason END
        FROM title_fit_results t
        WHERE l.campaign_id = ${campaignId}::uuid
          AND l.status = 'pending'
          AND l.company_fit = 'fit'
          AND l.title IS NOT NULL
          AND btrim(l.title) <> ''
          AND lower(regexp_replace(btrim(l.title), '[[:space:]]+', ' ', 'g')) = t.normalized_title
          AND t.campaign_id = ${campaignId}::uuid
          AND t.fit IS NOT NULL
      `);

      await tx.execute(sql`
        UPDATE campaigns
        SET stage = 'finalize',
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

  const prompt = titlePrompt?.trim() || DEFAULT_TITLE_PROMPT;
  const batches: ClaimedTitleRow[][] = [];
  for (let i = 0; i < claimed.length; i += env.titleBatchSize) {
    batches.push(claimed.slice(i, i + env.titleBatchSize));
  }

  const limit = pLimit(env.llmConcurrency);
  let processedUnits = 0;
  let rateLimitedSeconds: number | null = null;
  let fatalError: unknown = null;

  await Promise.all(
    batches.map((batch) =>
      limit(async () => {
        const candidates: TitleCandidate[] = batch.map((row) => ({
          id: row.normalized_title,
          title: row.sample_title ?? row.normalized_title,
        }));

        try {
          const decisionMap = await evaluator(candidates, prompt);
          const updates: {
            normalized_title: string;
            fit: string;
            reason: string;
          }[] = [];

          for (const row of batch) {
            const decision = decisionMap.get(row.normalized_title);
            if (!decision) {
              throw new Error(`Missing decision for ${row.normalized_title}`);
            }
            updates.push({
              normalized_title: row.normalized_title,
              fit: decision.fit,
              reason: decision.reason,
            });
          }

          await db.execute(sql`
            UPDATE title_fit_results AS t
            SET status = 'completed',
                fit = v.fit,
                reason = v.reason,
                lease_expires_at = NULL,
                error = NULL,
                updated_at = NOW()
            FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb)
              AS v(normalized_title text, fit text, reason text)
            WHERE t.campaign_id = ${campaignId}::uuid
              AND t.normalized_title = v.normalized_title
          `);

          processedUnits += batch.length;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);

          if (err instanceof RateLimitError) {
            await db
              .update(titleFitResults)
              .set({
                status: "pending",
                leaseExpiresAt: null,
                attempts: sql`GREATEST(0, ${titleFitResults.attempts} - 1)`,
                error: null,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(titleFitResults.campaignId, campaignId),
                  inArray(
                    titleFitResults.normalizedTitle,
                    batch.map((r) => r.normalized_title)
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
            .map((r) => r.normalized_title);
          const failedKeys = batch
            .filter((r) => r.attempts >= maxAttempts)
            .map((r) => r.normalized_title);

          if (retryKeys.length > 0) {
            await db
              .update(titleFitResults)
              .set({
                status: "pending",
                leaseExpiresAt: null,
                error: message,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(titleFitResults.campaignId, campaignId),
                  inArray(titleFitResults.normalizedTitle, retryKeys)
                )
              );
          }
          if (failedKeys.length > 0) {
            await db
              .update(titleFitResults)
              .set({
                status: "failed",
                leaseExpiresAt: null,
                error: message,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(titleFitResults.campaignId, campaignId),
                  inArray(titleFitResults.normalizedTitle, failedKeys)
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
