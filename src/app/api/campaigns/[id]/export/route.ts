import { and, asc, eq, gt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { campaigns, leads } from "@/db/schema";

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const url = new URL(request.url);
    const scope = url.searchParams.get("scope") ?? "qualified";

    const db = getDb();
    const [campaign] = await db
      .select({ id: campaigns.id, name: campaigns.name })
      .from(campaigns)
      .where(eq(campaigns.id, id));

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const slug = campaign.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "campaign";

    const headers = [
      "row_index",
      "email",
      "clean_first_name",
      "first_name",
      "last_name",
      "title",
      "clean_company_name",
      "company_name",
      "company_domain",
      "industry",
      "employee_count",
      "location",
      "company_fit",
      "title_fit",
      "status",
      "drop_reason",
    ];

    const encoder = new TextEncoder();
    const batchSize = 1000;

    const stream = new ReadableStream({
      async start(controller) {
        try {
          controller.enqueue(encoder.encode(`${headers.join(",")}\r\n`));

          let lastId = 0;
          while (true) {
            const conditions = [
              eq(leads.campaignId, id),
              gt(leads.id, lastId),
            ];
            if (scope !== "all") {
              conditions.push(eq(leads.status, "qualified"));
            }

            const batch = await db
              .select({
                id: leads.id,
                rowIndex: leads.rowIndex,
                email: leads.email,
                cleanFirstName: leads.cleanFirstName,
                firstName: leads.firstName,
                lastName: leads.lastName,
                title: leads.title,
                cleanCompanyName: leads.cleanCompanyName,
                companyName: leads.companyName,
                companyDomain: leads.companyDomain,
                industry: leads.industry,
                employeeCount: leads.employeeCount,
                location: leads.location,
                companyFit: leads.companyFit,
                titleFit: leads.titleFit,
                status: leads.status,
                dropReason: leads.dropReason,
              })
              .from(leads)
              .where(and(...conditions))
              .orderBy(asc(leads.id))
              .limit(batchSize);

            if (batch.length === 0) break;

            const lines = batch.map((row) =>
              [
                row.rowIndex,
                row.email,
                row.cleanFirstName,
                row.firstName,
                row.lastName,
                row.title,
                row.cleanCompanyName,
                row.companyName,
                row.companyDomain,
                row.industry,
                row.employeeCount,
                row.location,
                row.companyFit,
                row.titleFit,
                row.status,
                row.dropReason,
              ]
                .map(escapeCsvCell)
                .join(",")
            );

            controller.enqueue(encoder.encode(`${lines.join("\r\n")}\r\n`));
            lastId = batch[batch.length - 1].id;
            if (batch.length < batchSize) break;
          }

          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${slug}-${scope}-leads.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("GET /api/campaigns/[id]/export failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to export CSV" },
      { status: 500 }
    );
  }
}
