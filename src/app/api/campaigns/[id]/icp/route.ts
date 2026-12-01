import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { campaigns } from "@/db/schema";
import { getEnvConfig } from "@/lib/env";
import { generatePromptsFromIcp } from "@/lib/llm/client";
import {
  DEFAULT_COMPANY_PROMPT,
  DEFAULT_TITLE_PROMPT,
} from "@/lib/llm/prompts";
import { extractPdfText } from "@/lib/pdf/extract";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const db = getDb();

    const [campaign] = await db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(eq(campaigns.id, id));

    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please attach a PDF file under the 'file' field." },
        { status: 400 }
      );
    }

    const buffer = await file.arrayBuffer();
    const icpText = await extractPdfText(buffer);

    if (!icpText) {
      return NextResponse.json(
        { error: "Could not extract readable text from the uploaded PDF." },
        { status: 400 }
      );
    }

    let companyPrompt = DEFAULT_COMPANY_PROMPT;
    let titlePrompt = DEFAULT_TITLE_PROMPT;
    let warning: string | null = null;

    const { llmApiKey } = getEnvConfig();
    if (!llmApiKey) {
      warning =
        "LLM_API_KEY is not configured; saved extracted ICP text with default editable prompts.";
    } else {
      try {
        const generated = await generatePromptsFromIcp(icpText);
        companyPrompt = generated.company_fit_prompt;
        titlePrompt = generated.title_fit_prompt;
      } catch (llmErr) {
        const msg = llmErr instanceof Error ? llmErr.message : String(llmErr);
        warning = `ICP text extracted, but Gemini prompt generation hit a temporary error (${msg}). Saved default editable prompts so you can proceed or retry.`;
      }
    }

    const [updated] = await db
      .update(campaigns)
      .set({
        icpText,
        icpFileName: file.name,
        companyPrompt,
        titlePrompt,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    return NextResponse.json({
      campaign: updated,
      icpText,
      companyPrompt,
      titlePrompt,
      warning,
    });
  } catch (err) {
    console.error("POST /api/campaigns/[id]/icp failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process ICP PDF" },
      { status: 500 }
    );
  }
}
