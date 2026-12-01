import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { campaigns } from "@/db/schema";

const updatePromptsSchema = z.object({
  companyPrompt: z.string().trim().min(10, "Company prompt is too short"),
  titlePrompt: z.string().trim().min(10, "Title prompt is too short"),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const parsed = updatePromptsSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid prompt payload" },
        { status: 400 }
      );
    }

    const db = getDb();
    const [updated] = await db
      .update(campaigns)
      .set({
        companyPrompt: parsed.data.companyPrompt,
        titlePrompt: parsed.data.titlePrompt,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    return NextResponse.json({ campaign: updated });
  } catch (err) {
    console.error("PATCH /api/campaigns/[id]/prompts failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save prompts" },
      { status: 500 }
    );
  }
}
