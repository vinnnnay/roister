import { NextResponse } from "next/server";
import { runCampaignTick } from "@/lib/pipeline/tick";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const result = await runCampaignTick(id);
    return NextResponse.json(result);
  } catch (err) {
    console.error("POST /api/campaigns/[id]/tick failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Tick failed" },
      { status: 500 }
    );
  }
}
