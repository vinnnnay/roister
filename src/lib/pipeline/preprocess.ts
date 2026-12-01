import { sql } from "drizzle-orm";
import { withPoolTx } from "@/db/client";

type PoolTx = Parameters<Parameters<typeof withPoolTx>[0]>[0];

export const POSTGRES_EMAIL_REGEX = String.raw`^[^]@.<>()[,;:"\s]+(\.[^]@.<>()[,;:"\s]+)*@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$`;

export interface PreprocessSummary {
  blankDropped: number;
  malformedDropped: number;
  duplicateDropped: number;
  remainingPending: number;
  uniqueCompaniesSeeded: number;
}

/**
 * Seeds company_fit_results from all currently pending leads in a campaign.
 */
export async function seedCompanyFitWorkItems(
  tx: PoolTx,
  campaignId: string
): Promise<number> {
  const seedRes = await tx.execute(sql`
    INSERT INTO company_fit_results (
      campaign_id,
      company_key,
      company_name,
      company_domain,
      industry,
      employee_count,
      location,
      description,
      status
    )
    SELECT DISTINCT ON (company_key)
      campaign_id,
      company_key,
      company_name,
      company_domain,
      industry,
      employee_count,
      location,
      description,
      'pending'
    FROM leads
    WHERE campaign_id = ${campaignId}::uuid
      AND status = 'pending'
      AND company_key IS NOT NULL
    ORDER BY company_key,
      (CASE WHEN description IS NOT NULL THEN 0 ELSE 1 END),
      (CASE WHEN industry IS NOT NULL THEN 0 ELSE 1 END),
      row_index ASC
    ON CONFLICT (campaign_id, company_key) DO NOTHING
  `);
  return Number(seedRes.rowCount ?? 0);
}

/**
 * Runs set-based SQL preprocessing on all pending leads in a campaign:
 * 1. Blank emails (null, empty, N/A, null, etc.) -> blank_email
 * 2. Malformed emails -> malformed_email
 * 3. Duplicate normalized emails (keep lowest row_index) -> duplicate_email
 * 4. Seeds unique companies into company_fit_results for the company_fit stage
 */
export async function runPreprocessing(
  campaignId: string
): Promise<PreprocessSummary> {
  return withPoolTx(async (tx) => {
    // 1. Blank emails
    const blankRes = await tx.execute(sql`
      UPDATE leads
      SET status = 'dropped',
          drop_reason = 'blank_email'
      WHERE campaign_id = ${campaignId}::uuid
        AND status = 'pending'
        AND (
          email IS NULL
          OR btrim(email) = ''
          OR lower(btrim(email)) IN ('n/a', 'na', 'null', 'none', 'nil', '-', '--', 'undefined')
        )
    `);

    // 2. Malformed emails
    const malformedRes = await tx.execute(sql`
      UPDATE leads
      SET status = 'dropped',
          drop_reason = 'malformed_email'
      WHERE campaign_id = ${campaignId}::uuid
        AND status = 'pending'
        AND (
          email_normalized IS NULL
          OR length(email_normalized) > 254
          OR email_normalized ~ '[[:space:]]'
          OR email_normalized !~* ${POSTGRES_EMAIL_REGEX}
        )
    `);

    // 3. Duplicate emails (keep earliest row_index)
    const dupRes = await tx.execute(sql`
      WITH ranked AS (
        SELECT id,
               row_number() OVER (
                 PARTITION BY campaign_id, email_normalized
                 ORDER BY row_index ASC, id ASC
               ) AS rn
        FROM leads
        WHERE campaign_id = ${campaignId}::uuid
          AND status = 'pending'
      )
      UPDATE leads l
      SET status = 'dropped',
          drop_reason = 'duplicate_email'
      FROM ranked r
      WHERE l.id = r.id
        AND r.rn > 1
    `);

    // 4. Seed unique companies for remaining pending leads
    const uniqueCompaniesSeeded = await seedCompanyFitWorkItems(tx, campaignId);

    const countRes = await tx.execute<{ cnt: string }>(sql`
      SELECT count(*)::text AS cnt
      FROM leads
      WHERE campaign_id = ${campaignId}::uuid
        AND status = 'pending'
    `);

    await tx.execute(sql`
      UPDATE campaigns
      SET stage = 'company_fit',
          updated_at = NOW()
      WHERE id = ${campaignId}::uuid
    `);

    return {
      blankDropped: Number(blankRes.rowCount ?? 0),
      malformedDropped: Number(malformedRes.rowCount ?? 0),
      duplicateDropped: Number(dupRes.rowCount ?? 0),
      remainingPending: Number(countRes.rows[0]?.cnt ?? 0),
      uniqueCompaniesSeeded,
    };
  });
}
