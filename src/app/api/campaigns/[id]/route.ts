import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { campaigns, importErrors } from "@/db/schema";
import { getCampaignProgress } from "@/lib/pipeline/tick";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const db = getDb();

    const [campaign] = await db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, id));

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const [progress, errors] = await Promise.all([
      getCampaignProgress(id),
      db
        .select()
        .from(importErrors)
        .where(eq(importErrors.campaignId, id))
        .orderBy(desc(importErrors.id))
        .limit(100),
    ]);

    return NextResponse.json({
      campaign,
      progress,
      importErrors: errors,
    });
  } catch (err) {
    console.error("GET /api/campaigns/[id] failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load campaign" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const db = getDb();
    const deleted = await db
      .delete(campaigns)
      .where(eq(campaigns.id, id))
      .returning({ id: campaigns.id });

    if (deleted.length === 0) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error("DELETE /api/campaigns/[id] failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete campaign" },
      { status: 500 }
    );
  }
}
