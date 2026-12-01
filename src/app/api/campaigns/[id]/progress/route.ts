import { NextResponse } from "next/server";
import { getCampaignProgress } from "@/lib/pipeline/tick";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const progress = await getCampaignProgress(id);
    if (!progress) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }
    return NextResponse.json({ progress });
  } catch (err) {
    console.error("GET /api/campaigns/[id]/progress failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load progress" },
      { status: 500 }
    );
  }
}
