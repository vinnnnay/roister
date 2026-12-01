import { GoogleGenAI } from "@google/genai";
import { getEnvConfig } from "@/lib/env";
import { ICP_META_PROMPT } from "@/lib/llm/prompts";
import {
  FitDecision,
  GeneratedPrompts,
  fitBatchResponseSchema,
  generatedPromptsSchema,
} from "@/lib/llm/schemas";

export interface CompanyCandidate {
  id: string;
  companyName: string | null;
  companyDomain: string | null;
  industry: string | null;
  employeeCount: string | null;
  location: string | null;
  description: string | null;
}

export interface TitleCandidate {
  id: string;
  title: string;
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = "";

function getGeminiClient(): GoogleGenAI {
  const { llmApiKey } = getEnvConfig();
  if (!llmApiKey) {
    throw new Error(
      "LLM_API_KEY (or GEMINI_API_KEY) is not configured in environment variables."
    );
  }
  if (!cachedClient || cachedApiKey !== llmApiKey) {
    cachedClient = new GoogleGenAI({ apiKey: llmApiKey });
    cachedApiKey = llmApiKey;
  }
  return cachedClient;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced ? fenced[1].trim() : trimmed;
}

export class RateLimitError extends Error {
  retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds = 30) {
    super(message);
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function parseRetryDelaySeconds(message: string): number {
  const retryInMatch = message.match(/retry in\s+([\d.]+)s/i);
  if (retryInMatch) {
    return Math.min(60, Math.max(5, Math.ceil(Number(retryInMatch[1]))));
  }
  const jsonDelayMatch = message.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (jsonDelayMatch) {
    return Math.min(60, Math.max(5, Number(jsonDelayMatch[1])));
  }
  return 25;
}

function getModelChain(primaryModel: string): string[] {
  const configuredFallbacks = (process.env.LLM_FALLBACK_MODELS ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

  const defaults = [
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-flash-latest",
    "gemini-flash-lite-latest",
  ];

  const seen = new Set<string>();
  const chain: string[] = [];
  for (const model of [primaryModel, ...configuredFallbacks, ...defaults]) {
    if (model && !seen.has(model)) {
      seen.add(model);
      chain.push(model);
    }
  }
  return chain;
}

function isRateLimitOrUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("404") ||
    msg.includes("NOT_FOUND") ||
    msg.includes("high demand") ||
    msg.includes("Quota exceeded")
  );
}

function isQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("Quota exceeded") ||
    msg.includes("503") ||
    msg.includes("UNAVAILABLE")
  );
}

async function callGeminiJson(prompt: string, systemInstruction?: string): Promise<unknown> {
  const { llmModel } = getEnvConfig();
  const ai = getGeminiClient();
  const models = getModelChain(llmModel);

  let lastError: unknown;
  let lastRateLimitError: unknown = null;

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          temperature: 0,
          responseMimeType: "application/json",
          ...(systemInstruction ? { systemInstruction } : {}),
        },
      });

      const text = response.text;
      if (!text) {
        throw new Error("Empty response from Gemini API");
      }
      return JSON.parse(extractJsonText(text));
    } catch (err) {
      lastError = err;
      if (isQuotaExhaustedError(err)) {
        lastRateLimitError = err;
      }
      if (!isRateLimitOrUnavailableError(err)) {
        // Non-rate-limit error (e.g. malformed JSON): retry same model once after short backoff
        await sleep(500);
        try {
          const retryResponse = await ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              temperature: 0,
              responseMimeType: "application/json",
              ...(systemInstruction ? { systemInstruction } : {}),
            },
          });
          const retryText = retryResponse.text;
          if (!retryText) throw new Error("Empty response from Gemini API");
          return JSON.parse(extractJsonText(retryText));
        } catch (retryErr) {
          throw retryErr;
        }
      }
      // On 429/503/404, immediately try the next model in the fallback chain
    }
  }

  if (lastRateLimitError) {
    const msg =
      lastRateLimitError instanceof Error
        ? lastRateLimitError.message
        : String(lastRateLimitError);
    throw new RateLimitError(msg, parseRetryDelaySeconds(msg));
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Gemini API call failed after fallbacks");
}

export async function generatePromptsFromIcp(
  icpText: string
): Promise<GeneratedPrompts> {
  const truncated = icpText.slice(0, 60_000);
  const raw = await callGeminiJson(
    `Ideal Customer Profile (ICP) Document:\n\n${truncated}`,
    ICP_META_PROMPT
  );
  return generatedPromptsSchema.parse(raw);
}

async function evaluateBatchWithMissingRecovery<T extends { id: string }>(
  items: T[],
  buildPrompt: (subset: T[]) => string,
  systemInstruction: string
): Promise<Map<string, FitDecision>> {
  const results = new Map<string, FitDecision>();
  let remaining = [...items];
  let subBatchLimit = items.length;

  // Initial pass plus up to 2 targeted recovery rounds with smaller chunks for missing IDs
  for (let round = 0; round < 3 && remaining.length > 0; round++) {
    const chunks: T[][] = [];
    for (let i = 0; i < remaining.length; i += subBatchLimit) {
      chunks.push(remaining.slice(i, i + subBatchLimit));
    }

    for (const chunk of chunks) {
      const raw = await callGeminiJson(buildPrompt(chunk), systemInstruction);
      const parsed = fitBatchResponseSchema.parse(raw);
      for (const item of parsed) {
        if (!results.has(item.id)) {
          results.set(item.id, item);
        }
      }
    }

    remaining = remaining.filter((item) => !results.has(item.id));
    subBatchLimit = Math.max(1, Math.ceil(subBatchLimit / 2));
  }

  // If any IDs are still missing after recovery rounds, fail explicitly so batch can retry or flag
  if (remaining.length > 0) {
    throw new Error(
      `LLM response omitted ${remaining.length} item(s): ${remaining
        .slice(0, 5)
        .map((i) => i.id)
        .join(", ")}`
    );
  }

  return results;
}

export async function evaluateCompanyFitBatch(
  companies: CompanyCandidate[],
  companyPrompt: string
): Promise<Map<string, FitDecision>> {
  if (companies.length === 0) return new Map();

  const systemInstruction = `${companyPrompt}

You will receive a JSON array of companies. Each has an "id" field.
Evaluate EVERY company in the input array and return a JSON array of objects with the exact structure:
[{"id": "<same id>", "fit": "fit" | "no_fit", "reason": "<concise 1-sentence reason>"}]
Do not omit any id. Return ONLY JSON.`;

  return evaluateBatchWithMissingRecovery(
    companies,
    (subset) => JSON.stringify(subset),
    systemInstruction
  );
}

export async function evaluateTitleFitBatch(
  titles: TitleCandidate[],
  titlePrompt: string
): Promise<Map<string, FitDecision>> {
  if (titles.length === 0) return new Map();

  const systemInstruction = `${titlePrompt}

You will receive a JSON array of job titles. Each has an "id" field.
Evaluate EVERY item in the input array and return a JSON array of objects with the exact structure:
[{"id": "<same id>", "fit": "fit" | "no_fit", "reason": "<concise 1-sentence reason>"}]
Do not omit any id. Return ONLY JSON.`;

  return evaluateBatchWithMissingRecovery(
    titles,
    (subset) => JSON.stringify(subset),
    systemInstruction
  );
}
