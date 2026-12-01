import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { checkEmailDomainMatch } from "@/lib/clean/domain";
import { isPersonalEmail } from "@/lib/clean/email";
import { cleanCompanyName, cleanFirstName } from "@/lib/clean/names";

type PendingSurvivorRow = {
  id: number;
  email: string | null;
  first_name: string | null;
  company_name: string | null;
  company_domain: string | null;
};

export interface PostChecksTickResult {
  processedLeads: number;
  completed: boolean;
}

/**
 * Evaluates post-fit data checks (personal email, domain mismatch, name cleaning)
 * in batches of up to 2,000 pending survivors, then marks the campaign completed.
 */
export async function runPostChecksTick(
  campaignId: string,
  batchSize = 2000
): Promise<PostChecksTickResult> {
  const db = getDb();

  const rowsRes = await db.execute<PendingSurvivorRow>(sql`
    SELECT id, email, first_name, company_name, company_domain
    FROM leads
    WHERE campaign_id = ${campaignId}::uuid
      AND status = 'pending'
    ORDER BY id ASC
    LIMIT ${batchSize}
  `);

  const rows = rowsRes.rows;
  if (rows.length === 0) {
    await db.execute(sql`
      UPDATE campaigns
      SET status = 'completed',
          stage = 'finalize',
          updated_at = NOW()
      WHERE id = ${campaignId}::uuid
    `);
    return { processedLeads: 0, completed: true };
  }

  const updates: {
    id: number;
    status: string;
    drop_reason: string | null;
    clean_first_name: string | null;
    clean_company_name: string | null;
  }[] = [];

  for (const row of rows) {
    if (isPersonalEmail(row.email, row.company_domain)) {
      updates.push({
        id: row.id,
        status: "dropped",
        drop_reason: "personal_email",
        clean_first_name: null,
        clean_company_name: null,
      });
      continue;
    }

    const domainCheck = checkEmailDomainMatch(row.email, row.company_domain);
    if (!domainCheck.matches) {
      updates.push({
        id: row.id,
        status: "dropped",
        drop_reason: "domain_mismatch",
        clean_first_name: null,
        clean_company_name: null,
      });
      continue;
    }

    updates.push({
      id: row.id,
      status: "qualified",
      drop_reason: null,
      clean_first_name: cleanFirstName(row.first_name),
      clean_company_name: cleanCompanyName(row.company_name),
    });
  }

  await db.execute(sql`
    UPDATE leads AS l
    SET status = v.status,
        drop_reason = v.drop_reason,
        clean_first_name = v.clean_first_name,
        clean_company_name = v.clean_company_name
    FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb)
      AS v(id bigint, status text, drop_reason text, clean_first_name text, clean_company_name text)
    WHERE l.id = v.id
  `);

  const remainingRes = await db.execute<{ cnt: string }>(sql`
    SELECT count(*)::text AS cnt
    FROM leads
    WHERE campaign_id = ${campaignId}::uuid
      AND status = 'pending'
  `);
  const remaining = Number(remainingRes.rows[0]?.cnt ?? 0);

  if (remaining === 0) {
    await db.execute(sql`
      UPDATE campaigns
      SET status = 'completed',
          stage = 'finalize',
          updated_at = NOW()
      WHERE id = ${campaignId}::uuid
    `);
  }

  return {
    processedLeads: rows.length,
    completed: remaining === 0,
  };
}
