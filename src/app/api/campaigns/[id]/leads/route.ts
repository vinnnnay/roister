import { and, asc, eq, ilike, or, sql, SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { campaigns, leads } from "@/db/schema";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const url = new URL(request.url);

    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number.parseInt(url.searchParams.get("pageSize") ?? "50", 10) || 50)
    );
    const status = url.searchParams.get("status")?.trim();
    const companyFit = url.searchParams.get("companyFit")?.trim();
    const titleFit = url.searchParams.get("titleFit")?.trim();
    const dropReason = url.searchParams.get("dropReason")?.trim();
    const search = url.searchParams.get("search")?.trim();

    const db = getDb();
    const [campaign] = await db
      .select({
        id: campaigns.id,
        promptsUsedCompany: campaigns.promptsUsedCompany,
        promptsUsedTitle: campaigns.promptsUsedTitle,
        companyPrompt: campaigns.companyPrompt,
        titlePrompt: campaigns.titlePrompt,
      })
      .from(campaigns)
      .where(eq(campaigns.id, id));

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const conditions: SQL[] = [eq(leads.campaignId, id)];
    if (status && status !== "all") {
      conditions.push(eq(leads.status, status as "pending" | "dropped" | "qualified"));
    }
    if (companyFit && companyFit !== "all") {
      conditions.push(eq(leads.companyFit, companyFit as "fit" | "no_fit"));
    }
    if (titleFit && titleFit !== "all") {
      conditions.push(eq(leads.titleFit, titleFit as "fit" | "no_fit"));
    }
    if (dropReason && dropReason !== "all") {
      conditions.push(
        eq(
          leads.dropReason,
          dropReason as
            | "blank_email"
            | "malformed_email"
            | "duplicate_email"
            | "company_no_fit"
            | "title_no_fit"
            | "personal_email"
            | "domain_mismatch"
        )
      );
    }
    if (search) {
      const pattern = `%${search}%`;
      const searchCond = or(
        ilike(leads.email, pattern),
        ilike(leads.firstName, pattern),
        ilike(leads.cleanFirstName, pattern),
        ilike(leads.lastName, pattern),
        ilike(leads.companyName, pattern),
        ilike(leads.cleanCompanyName, pattern),
        ilike(leads.title, pattern)
      );
      if (searchCond) conditions.push(searchCond);
    }

    const whereClause = and(...conditions);
    const offset = (page - 1) * pageSize;

    const [rows, countRes] = await Promise.all([
      db
        .select({
          id: leads.id,
          rowIndex: leads.rowIndex,
          email: leads.email,
          firstName: leads.firstName,
          cleanFirstName: leads.cleanFirstName,
          lastName: leads.lastName,
          title: leads.title,
          companyName: leads.companyName,
          cleanCompanyName: leads.cleanCompanyName,
          companyDomain: leads.companyDomain,
          industry: leads.industry,
          employeeCount: leads.employeeCount,
          location: leads.location,
          status: leads.status,
          dropReason: leads.dropReason,
          companyFit: leads.companyFit,
          titleFit: leads.titleFit,
        })
        .from(leads)
        .where(whereClause)
        .orderBy(asc(leads.rowIndex))
        .limit(pageSize)
        .offset(offset),
      db
        .select({ total: sql<string>`count(*)::text` })
        .from(leads)
        .where(whereClause),
    ]);

    const total = Number(countRes[0]?.total ?? 0);

    return NextResponse.json({
      rows,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      promptsUsed: {
        companyPrompt: campaign.promptsUsedCompany ?? campaign.companyPrompt,
        titlePrompt: campaign.promptsUsedTitle ?? campaign.titlePrompt,
      },
    });
  } catch (err) {
    console.error("GET /api/campaigns/[id]/leads failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch leads" },
      { status: 500 }
    );
  }
}
