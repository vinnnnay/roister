import { beforeEach, describe, expect, it } from "vitest";
import { FitDecision } from "@/lib/llm/schemas";
import {
  checkPromptLabRateLimit,
  compareFitResults,
  CurrentFitEntry,
  resetPromptLabRateLimits,
} from "@/lib/pipeline/prompt-lab";

describe("compareFitResults", () => {
  const sampleItems: CurrentFitEntry[] = [
    {
      id: "dom:acme.io",
      label: "Acme Inc.",
      subtitle: "acme.io · B2B SaaS",
      fit: "fit",
      reason: "Target B2B SaaS company",
    },
    {
      id: "dom:retail.co",
      label: "Retail Co",
      subtitle: "retail.co · Retail",
      fit: "no_fit",
      reason: "Excluded vertical",
    },
    {
      id: "dom:fin.io",
      label: "FinTech IO",
      subtitle: "fin.io · FinTech",
      fit: "fit",
      reason: "Target FinTech platform",
    },
  ];

  it("handles no flips and caps unchanged examples at 5", () => {
    const manyItems: CurrentFitEntry[] = Array.from({ length: 8 }, (_, i) => ({
      id: `id:${i}`,
      label: `Company ${i}`,
      fit: i % 2 === 0 ? "fit" : "no_fit",
      reason: "Stored reason",
    }));

    const draft = new Map<string, FitDecision>(
      manyItems.map((item) => [
        item.id,
        { id: item.id, fit: item.fit, reason: "Draft agrees" },
      ])
    );

    const res = compareFitResults(manyItems, draft);
    expect(res.sampleSize).toBe(8);
    expect(res.unchanged).toBe(8);
    expect(res.flipsToFit).toBe(0);
    expect(res.flipsToNoFit).toBe(0);
    expect(res.missingIds).toEqual([]);
    expect(res.rows).toHaveLength(5);
    expect(res.rows.every((r) => r.change === "unchanged")).toBe(true);
  });

  it("handles all flips accurately", () => {
    const draft = new Map<string, FitDecision>([
      ["dom:acme.io", { id: "dom:acme.io", fit: "no_fit", reason: "Too small now" }],
      ["dom:retail.co", { id: "dom:retail.co", fit: "fit", reason: "Retail included" }],
      ["dom:fin.io", { id: "dom:fin.io", fit: "no_fit", reason: "Excluded FinTech" }],
    ]);

    const res = compareFitResults(sampleItems, draft);
    expect(res.sampleSize).toBe(3);
    expect(res.unchanged).toBe(0);
    expect(res.flipsToFit).toBe(1);
    expect(res.flipsToNoFit).toBe(2);
    expect(res.missingIds).toEqual([]);
    expect(res.rows).toHaveLength(3);
    expect(res.rows.map((r) => [r.id, r.change])).toEqual([
      ["dom:acme.io", "flipped_to_no_fit"],
      ["dom:retail.co", "flipped_to_fit"],
      ["dom:fin.io", "flipped_to_no_fit"],
    ]);
  });

  it("records missing IDs without counting them as flips or unchanged", () => {
    const draft = new Map<string, FitDecision>([
      ["dom:acme.io", { id: "dom:acme.io", fit: "fit", reason: "Still fits" }],
      ["dom:retail.co", { id: "dom:retail.co", fit: "fit", reason: "Now fits" }],
      // dom:fin.io intentionally omitted
    ]);

    const res = compareFitResults(sampleItems, draft);
    expect(res.sampleSize).toBe(2);
    expect(res.flipsToFit).toBe(1);
    expect(res.flipsToNoFit).toBe(0);
    expect(res.unchanged).toBe(1);
    expect(res.missingIds).toEqual(["dom:fin.io"]);
    // Flipped items come before unchanged examples
    expect(res.rows.map((r) => r.id)).toEqual(["dom:retail.co", "dom:acme.io"]);
  });
});

describe("checkPromptLabRateLimit", () => {
  beforeEach(() => {
    resetPromptLabRateLimits();
  });

  it("allows up to 6 requests per 60s per campaign and blocks the 7th", () => {
    const base = 1_700_000_000_000;
    for (let i = 0; i < 6; i++) {
      expect(checkPromptLabRateLimit("camp-1", base + i * 1000).allowed).toBe(true);
    }

    const blocked = checkPromptLabRateLimit("camp-1", base + 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Separate campaign has its own independent limit
    expect(checkPromptLabRateLimit("camp-2", base + 10_000).allowed).toBe(true);

    // After 60s window expires, camp-1 is allowed again
    expect(checkPromptLabRateLimit("camp-1", base + 61_000).allowed).toBe(true);
  });
});
