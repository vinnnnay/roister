import { describe, expect, it, vi, beforeEach } from "vitest";

const generateContentMock = vi.fn();

vi.mock("@google/genai", () => {
  return {
    GoogleGenAI: vi.fn().mockImplementation(() => ({
      models: {
        generateContent: generateContentMock,
      },
    })),
  };
});

import {
  evaluateCompanyFitBatch,
  evaluateTitleFitBatch,
} from "@/lib/llm/client";

describe("LLM batch evaluation and missing-ID recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_MODEL = "gemini-3.8-flash";
  });

  it("retries missing IDs in smaller chunks until all companies are scored", async () => {
    // First call omits "dom:two.io"; recovery round supplies it
    generateContentMock
      .mockResolvedValueOnce({
        text: '```json\n[{"id":"dom:one.io","fit":"fit","reason":"B2B SaaS match"}]\n```',
      })
      .mockResolvedValueOnce({
        text: '[{"id":"dom:two.io","fit":"no_fit","reason":"insufficient data"}]',
      });

    const result = await evaluateCompanyFitBatch(
      [
        {
          id: "dom:one.io",
          companyName: "One Inc",
          companyDomain: "one.io",
          industry: "SaaS",
          employeeCount: "120",
          location: "US",
          description: "Cloud API platform",
        },
        {
          id: "dom:two.io",
          companyName: "Two LLC",
          companyDomain: "two.io",
          industry: null,
          employeeCount: null,
          location: null,
          description: null,
        },
      ],
      "Evaluate ICP company fit"
    );

    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(result.get("dom:one.io")).toEqual({
      id: "dom:one.io",
      fit: "fit",
      reason: "B2B SaaS match",
    });
    expect(result.get("dom:two.io")).toEqual({
      id: "dom:two.io",
      fit: "no_fit",
      reason: "insufficient data",
    });
  });

  it("validates title batch decisions", async () => {
    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify([
        { id: "cto", fit: "fit", reason: "Executive technical decision-maker" },
        { id: "marketing intern", fit: "no_fit", reason: "Junior non-target role" },
      ]),
    });

    const result = await evaluateTitleFitBatch(
      [
        { id: "cto", title: "CTO" },
        { id: "marketing intern", title: "Marketing Intern" },
      ],
      "Evaluate ICP title fit"
    );

    expect(result.get("cto")?.fit).toBe("fit");
    expect(result.get("marketing intern")?.fit).toBe("no_fit");
  });
});
