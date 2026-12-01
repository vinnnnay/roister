import { FitDecision } from "@/lib/llm/schemas";
import { FitResult } from "@/db/schema";

export interface CurrentFitEntry {
  id: string;
  label: string;
  subtitle?: string | null;
  fit: FitResult;
  reason: string | null;
}

export type ComparisonChange =
  | "flipped_to_fit"
  | "flipped_to_no_fit"
  | "unchanged";

export interface ComparisonRow {
  id: string;
  label: string;
  subtitle: string | null;
  currentFit: FitResult;
  currentReason: string | null;
  draftFit: FitResult;
  draftReason: string;
  change: ComparisonChange;
}

export interface PromptComparisonResult {
  sampleSize: number;
  unchanged: number;
  flipsToFit: number;
  flipsToNoFit: number;
  missingIds: string[];
  rows: ComparisonRow[];
}

const MAX_UNCHANGED_EXAMPLES = 5;

/**
 * Compares stored fit decisions against draft prompt decisions for a sampled set
 * of companies or titles. Returns counts, missing IDs, all flipped rows, and up
 * to 5 unchanged examples.
 */
export function compareFitResults(
  current: readonly CurrentFitEntry[],
  draft: ReadonlyMap<string, FitDecision>
): PromptComparisonResult {
  let unchanged = 0;
  let flipsToFit = 0;
  let flipsToNoFit = 0;
  const missingIds: string[] = [];
  const flippedRows: ComparisonRow[] = [];
  const unchangedExamples: ComparisonRow[] = [];

  for (const item of current) {
    const draftDecision = draft.get(item.id);
    if (!draftDecision) {
      missingIds.push(item.id);
      continue;
    }

    let change: ComparisonChange = "unchanged";
    if (item.fit !== draftDecision.fit) {
      if (draftDecision.fit === "fit") {
        change = "flipped_to_fit";
        flipsToFit++;
      } else {
        change = "flipped_to_no_fit";
        flipsToNoFit++;
      }
    } else {
      unchanged++;
    }

    const row: ComparisonRow = {
      id: item.id,
      label: item.label,
      subtitle: item.subtitle ?? null,
      currentFit: item.fit,
      currentReason: item.reason,
      draftFit: draftDecision.fit,
      draftReason: draftDecision.reason,
      change,
    };

    if (change === "unchanged") {
      if (unchangedExamples.length < MAX_UNCHANGED_EXAMPLES) {
        unchangedExamples.push(row);
      }
    } else {
      flippedRows.push(row);
    }
  }

  return {
    sampleSize: flipsToFit + flipsToNoFit + unchanged,
    unchanged,
    flipsToFit,
    flipsToNoFit,
    missingIds,
    rows: [...flippedRows, ...unchangedExamples],
  };
}

// Per-campaign sliding-window rate limiter for Prompt Lab test runs
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 6;
const campaignTestTimestamps = new Map<string, number[]>();

export interface RateLimitCheck {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkPromptLabRateLimit(
  campaignId: string,
  nowMs = Date.now()
): RateLimitCheck {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const recent = (campaignTestTimestamps.get(campaignId) ?? []).filter(
    (ts) => ts > cutoff
  );

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - nowMs) / 1000)
    );
    campaignTestTimestamps.set(campaignId, recent);
    return { allowed: false, retryAfterSeconds };
  }

  recent.push(nowMs);
  campaignTestTimestamps.set(campaignId, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetPromptLabRateLimits(): void {
  campaignTestTimestamps.clear();
}
