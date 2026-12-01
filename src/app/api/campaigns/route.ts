import { desc, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { campaigns } from "@/db/schema";
import {
  DEFAULT_COMPANY_PROMPT,
  DEFAULT_TITLE_PROMPT,
} from "@/lib/llm/prompts";

const createCampaignSchema = z.object({
  name: z.string().trim().min(1, "Campaign name is required").max(200),
});

export async function GET() {
  try {
    const db = getDb();
    const res = await db.execute<{
      id: string;
      name: string;
      status: string;
      stage: string;
      csv_file_name: string | null;
      icp_file_name: string | null;
      created_at: string;
      updated_at: string;
      total_leads: string;
      qualified_leads: string;
    }>(sql`
      SELECT
        c.id,
        c.name,
        c.status,
        c.stage,
        c.csv_file_name,
        c.icp_file_name,
        c.created_at,
        c.updated_at,
        count(l.id)::text AS total_leads,
        count(l.id) FILTER (WHERE l.status = 'qualified')::text AS qualified_leads
      FROM campaigns c
      LEFT JOIN leads l ON l.campaign_id = c.id
      GROUP BY c.id
      ORDER BY c.created_at DESC
    `);

    const items = res.rows.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      stage: row.stage,
      csvFileName: row.csv_file_name,
      icpFileName: row.icp_file_name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      totalLeads: Number(row.total_leads ?? 0),
      qualifiedLeads: Number(row.qualified_leads ?? 0),
    }));

    return NextResponse.json({ campaigns: items });
  } catch (err) {
    console.error("GET /api/campaigns failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to list campaigns" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = createCampaignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 }
      );
    }

    const db = getDb();
    const [created] = await db
      .insert(campaigns)
      .values({
        name: parsed.data.name,
        status: "draft",
        stage: "import",
        companyPrompt: DEFAULT_COMPANY_PROMPT,
        titlePrompt: DEFAULT_TITLE_PROMPT,
      })
      .returning();

    return NextResponse.json({ campaign: created }, { status: 201 });
  } catch (err) {
    console.error("POST /api/campaigns failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create campaign" },
      { status: 500 }
    );
  }
}
