import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { campaigns, importErrors, leads } from "@/db/schema";
import { buildColumnMapping, mapCsvRow } from "@/lib/csv/header-map";

const importChunkSchema = z.object({
  csvFileName: z.string().optional(),
  rows: z
    .array(
      z.object({
        rowIndex: z.number().int().nonnegative(),
        data: z.record(z.unknown()),
      })
    )
    .max(5000),
  parseErrors: z
    .array(
      z.object({
        rowIndex: z.number().int().nonnegative().nullable().optional(),
        message: z.string(),
        rawLine: z.string().nullable().optional(),
      })
    )
    .optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const parsed = importChunkSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid import payload" },
        { status: 400 }
      );
    }

    const db = getDb();
    const [campaign] = await db
      .select({ id: campaigns.id, csvFileName: campaigns.csvFileName })
      .from(campaigns)
      .where(eq(campaigns.id, id));

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const { csvFileName, rows, parseErrors } = parsed.data;

    if (csvFileName && csvFileName !== campaign.csvFileName) {
      await db
        .update(campaigns)
        .set({ csvFileName, updatedAt: new Date() })
        .where(eq(campaigns.id, id));
    }

    let insertedCount = 0;

    if (rows.length > 0) {
      const sampleHeaders = Object.keys(rows[0].data);
      const columnMapping = buildColumnMapping(sampleHeaders);

      const values = rows.map((item) => {
        const mapped = mapCsvRow(item.data, item.rowIndex, columnMapping);
        return {
          campaignId: id,
          rowIndex: mapped.rowIndex,
          raw: mapped.raw,
          email: mapped.email,
          emailNormalized: mapped.emailNormalized,
          firstName: mapped.firstName,
          lastName: mapped.lastName,
          title: mapped.title,
          companyName: mapped.companyName,
          companyDomain: mapped.companyDomain,
          companyKey: mapped.companyKey,
          industry: mapped.industry,
          employeeCount: mapped.employeeCount,
          location: mapped.location,
          description: mapped.description,
          status: "pending" as const,
        };
      });

      const inserted = await db
        .insert(leads)
        .values(values)
        .onConflictDoNothing({
          target: [leads.campaignId, leads.rowIndex],
        })
        .returning({ id: leads.id });

      insertedCount = inserted.length;
    }

    if (parseErrors && parseErrors.length > 0) {
      await db.insert(importErrors).values(
        parseErrors.map((err) => ({
          campaignId: id,
          rowIndex: err.rowIndex ?? null,
          message: err.message,
          rawLine: err.rawLine ?? null,
        }))
      );
    }

    return NextResponse.json({
      insertedCount,
      receivedRows: rows.length,
      recordedErrors: parseErrors?.length ?? 0,
    });
  } catch (err) {
    console.error("POST /api/campaigns/[id]/import failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to import CSV chunk" },
      { status: 500 }
    );
  }
}
