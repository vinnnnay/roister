import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { campaigns } from "@/db/schema";

export async function POST(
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

    if (campaign.status === "completed") {
      return NextResponse.json({ campaign });
    }

    const [updated] = await db
      .update(campaigns)
      .set({
        status: "processing",
        error: null,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    return NextResponse.json({ campaign: updated });
  } catch (err) {
    console.error("POST /api/campaigns/[id]/resume failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to resume campaign" },
      { status: 500 }
    );
  }
}
