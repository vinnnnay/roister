"use client";

import { useState } from "react";
import {
  AlertTriangle,
  FlaskConical,
  Loader2,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import type { PromptComparisonResult } from "@/lib/pipeline/prompt-lab";

interface PromptLabPanelProps {
  campaignId: string;
  type: "company" | "title";
  promptValue: string;
  isProcessing: boolean;
  hasScoredData: boolean;
  onApplyAndRerun: (type: "company" | "title") => Promise<void>;
}

export function PromptLabPanel({
  campaignId,
  type,
  promptValue,
  isProcessing,
  hasScoredData,
  onApplyAndRerun,
}: PromptLabPanelProps) {
  const [testing, setTesting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PromptComparisonResult | null>(null);

  const disabledReason = isProcessing
    ? "Testing is disabled while the campaign is processing."
    : !hasScoredData
      ? `Run ${type === "company" ? "company fit" : "title fit"} first to sample scored items.`
      : promptValue.trim().length < 10
        ? "Prompt must be at least 10 characters."
        : null;

  async function runSampleTest() {
    setTesting(true);
    setError(null);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/prompts/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          prompt: promptValue,
          sampleSize: 50,
        }),
      });
      const data = (await res.json()) as PromptComparisonResult & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to test prompt on sample");
      }
      setResult(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to test prompt on sample"
      );
    } finally {
      setTesting(false);
    }
  }

  async function handleApplyClick() {
    setApplying(true);
    setError(null);
    try {
      await onApplyAndRerun(type);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to apply prompt and re-run"
      );
    } finally {
      setApplying(false);
    }
  }

  return (
    <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={Boolean(disabledReason) || testing || applying}
          onClick={runSampleTest}
          title={disabledReason ?? "Test this draft prompt on up to 50 random scored items"}
          className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs font-semibold text-blue-800 transition hover:bg-blue-100/70 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {testing ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <FlaskConical size={14} />
          )}
          {testing ? "Testing sample..." : "Test on sample"}
        </button>

        {disabledReason && (
          <span className="text-[11px] text-slate-400">{disabledReason}</span>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-800">
                Prompt Lab summary
              </p>
              <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                <span className="font-semibold text-emerald-700">
                  {result.flipsToFit}
                </span>{" "}
                flip to fit,{" "}
                <span className="font-semibold text-rose-700">
                  {result.flipsToNoFit}
                </span>{" "}
                flip to no_fit,{" "}
                <span className="font-semibold text-slate-800">
                  {result.unchanged}
                </span>{" "}
                unchanged, sample of{" "}
                <span className="font-semibold text-slate-800">
                  {result.sampleSize}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isProcessing || testing || applying}
                onClick={runSampleTest}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw
                  size={12}
                  className={testing ? "animate-spin" : undefined}
                />
                Re-sample
              </button>
              <button
                type="button"
                disabled={isProcessing || testing || applying}
                onClick={handleApplyClick}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#172554] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
              >
                <RotateCcw size={12} />
                {applying ? "Applying..." : "Apply and re-run"}
              </button>
            </div>
          </div>

          {result.missingIds.length > 0 && (
            <p className="text-[11px] text-amber-700">
              {result.missingIds.length} sampled item(s) were omitted by the model response.
            </p>
          )}

          {result.rows.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full min-w-[540px] text-left">
                <thead className="bg-slate-50">
                  <tr className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="px-3 py-2">
                      {type === "company" ? "Company" : "Title"}
                    </th>
                    <th className="px-3 py-2">Current</th>
                    <th className="px-3 py-2">Draft</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.rows.map((row) => (
                    <tr
                      key={row.id}
                      className={
                        row.change === "unchanged"
                          ? "bg-slate-50/40"
                          : "bg-white"
                      }
                    >
                      <td className="px-3 py-2.5 align-top">
                        <p className="text-xs font-semibold text-slate-800">
                          {row.label}
                        </p>
                        {row.subtitle && (
                          <p className="mt-0.5 text-[10px] text-slate-400">
                            {row.subtitle}
                          </p>
                        )}
                        <p className="mt-1 text-[10px] font-medium text-slate-400">
                          {row.change === "unchanged"
                            ? "Unchanged example"
                            : row.change === "flipped_to_fit"
                              ? "Flipped to fit"
                              : "Flipped to no_fit"}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <StatusBadge value={row.currentFit} />
                        {row.currentReason && (
                          <p className="mt-1 text-[11px] leading-4 text-slate-500">
                            {row.currentReason}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <StatusBadge value={row.draftFit} />
                        <p className="mt-1 text-[11px] leading-4 text-slate-600">
                          {row.draftReason}
                        </p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
