"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  ListChecks,
  Pause,
  Play,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PromptLabPanel } from "@/components/PromptLabPanel";
import { StatusBadge } from "@/components/StatusBadge";
import { uploadCsvInChunks } from "@/lib/csv/client-upload";

interface Campaign {
  id: string;
  name: string;
  status: "draft" | "processing" | "paused" | "completed" | "failed";
  stage: "import" | "clean" | "company_fit" | "title_fit" | "finalize";
  icpText: string | null;
  icpFileName: string | null;
  csvFileName: string | null;
  companyPrompt: string | null;
  titlePrompt: string | null;
  promptsUsedCompany: string | null;
  promptsUsedTitle: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ProgressData {
  campaignId: string;
  name: string;
  status: Campaign["status"];
  stage: Campaign["stage"];
  error: string | null;
  counts: {
    totalImported: number;
    droppedBlankEmail: number;
    droppedMalformedEmail: number;
    droppedDuplicateEmail: number;
    remainingAfterPreprocessing: number;
    companyFit: number;
    companyNoFit: number;
    titleFit: number;
    titleNoFit: number;
    droppedPersonalEmail: number;
    droppedDomainMismatch: number;
    qualified: number;
    pending: number;
    uniqueCompaniesTotal: number;
    uniqueCompaniesScored: number;
    uniqueTitlesTotal: number;
    uniqueTitlesScored: number;
    importErrors: number;
  };
}

interface ImportErrorRow {
  id: number;
  rowIndex: number | null;
  message: string;
  rawLine: string | null;
  createdAt: string;
}

interface LeadRow {
  id: number;
  rowIndex: number;
  email: string | null;
  firstName: string | null;
  cleanFirstName: string | null;
  lastName: string | null;
  title: string | null;
  companyName: string | null;
  cleanCompanyName: string | null;
  companyDomain: string | null;
  industry: string | null;
  employeeCount: string | null;
  location: string | null;
  status: string;
  dropReason: string | null;
  companyFit: string | null;
  titleFit: string | null;
}

const STAGES: { key: Campaign["stage"]; label: string }[] = [
  { key: "import", label: "Import" },
  { key: "clean", label: "Clean" },
  { key: "company_fit", label: "Company Fit" },
  { key: "title_fit", label: "Title Fit" },
  { key: "finalize", label: "Finalize" },
];

function computeProgressPercent(progress: ProgressData | null): number {
  if (!progress) return 0;
  if (progress.status === "completed") return 100;
  const c = progress.counts;
  if (progress.stage === "import") return c.totalImported > 0 ? 10 : 0;
  if (progress.stage === "clean") return 20;
  if (progress.stage === "company_fit") {
    const ratio =
      c.uniqueCompaniesTotal > 0
        ? c.uniqueCompaniesScored / c.uniqueCompaniesTotal
        : 0;
    return Math.round(25 + ratio * 35);
  }
  if (progress.stage === "title_fit") {
    const ratio =
      c.uniqueTitlesTotal > 0 ? c.uniqueTitlesScored / c.uniqueTitlesTotal : 0;
    return Math.round(60 + ratio * 30);
  }
  if (progress.stage === "finalize") return 95;
  return 0;
}

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const campaignId = params.id;

  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const [importErrors, setImportErrors] = useState<ImportErrorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"Overview" | "Prompts" | "Files" | "Leads">(
    "Overview"
  );

  // Prompts editor state
  const [companyPromptDraft, setCompanyPromptDraft] = useState("");
  const [titlePromptDraft, setTitlePromptDraft] = useState("");
  const [savingPrompts, setSavingPrompts] = useState(false);

  // Leads table state
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [leadsTotal, setLeadsTotal] = useState(0);
  const [leadsPage, setLeadsPage] = useState(1);
  const [leadsTotalPages, setLeadsTotalPages] = useState(1);
  const [leadsLoading, setLeadsLoading] = useState(false);
  const [leadStatusFilter, setLeadStatusFilter] = useState("all");
  const [companyFitFilter, setCompanyFitFilter] = useState("all");
  const [titleFitFilter, setTitleFitFilter] = useState("all");
  const [leadSearch, setLeadSearch] = useState("");
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<number>>(new Set());
  const [promptsUsed, setPromptsUsed] = useState<{
    companyPrompt: string | null;
    titlePrompt: string | null;
  }>({ companyPrompt: null, titlePrompt: null });

  // Files tab upload state
  const [uploadingFile, setUploadingFile] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const tickActiveRef = useRef(false);

  const loadCampaign = useCallback(async () => {
    try {
      const res = await fetch(`/api/campaigns/${campaignId}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to load campaign");
      setCampaign(data.campaign);
      setProgress(data.progress);
      setImportErrors(data.importErrors ?? []);
      setCompanyPromptDraft(data.campaign.companyPrompt ?? "");
      setTitlePromptDraft(data.campaign.titlePrompt ?? "");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error loading campaign");
    } finally {
      setLoading(false);
    }
  }, [campaignId]);

  const fetchProgress = useCallback(async () => {
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/progress`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.progress) {
        setProgress(data.progress);
        setCampaign((prev) =>
          prev
            ? {
                ...prev,
                status: data.progress.status,
                stage: data.progress.stage,
                error: data.progress.error,
              }
            : prev
        );
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [campaignId]);

  const fetchLeads = useCallback(async () => {
    setLeadsLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(leadsPage),
        pageSize: "50",
        status: leadStatusFilter,
        companyFit: companyFitFilter,
        titleFit: titleFitFilter,
        search: leadSearch,
      });
      const res = await fetch(`/api/campaigns/${campaignId}/leads?${qs}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to load leads");
      setLeads(data.rows ?? []);
      setLeadsTotal(data.total ?? 0);
      setLeadsTotalPages(data.totalPages ?? 1);
      setPromptsUsed(
        data.promptsUsed ?? { companyPrompt: null, titlePrompt: null }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leads");
    } finally {
      setLeadsLoading(false);
    }
  }, [
    campaignId,
    leadsPage,
    leadStatusFilter,
    companyFitFilter,
    titleFitFilter,
    leadSearch,
  ]);

  useEffect(() => {
    loadCampaign();
  }, [loadCampaign]);

  useEffect(() => {
    if (tab === "Leads") {
      fetchLeads();
    }
  }, [tab, fetchLeads]);

  // Poll progress every ~2s while processing
  useEffect(() => {
    if (campaign?.status !== "processing") return;
    const interval = setInterval(fetchProgress, 2000);
    return () => clearInterval(interval);
  }, [campaign?.status, fetchProgress]);

  // Frontend tick driver loop while status === "processing"
  useEffect(() => {
    if (campaign?.status !== "processing") {
      tickActiveRef.current = false;
      return;
    }
    if (tickActiveRef.current) return;
    tickActiveRef.current = true;
    let cancelled = false;

    async function runTickLoop() {
      while (!cancelled) {
        try {
          const res = await fetch(`/api/campaigns/${campaignId}/tick`, {
            method: "POST",
          });
          const data = await res.json();

          if (!res.ok) {
            setError(data.error ?? "Processing tick failed");
            await loadCampaign();
            break;
          }

          if (data.progress) {
            setProgress(data.progress);
            setCampaign((prev) =>
              prev
                ? {
                    ...prev,
                    status: data.progress.status,
                    stage: data.progress.stage,
                    error: data.progress.error,
                  }
                : prev
            );

            if (data.progress.status !== "processing") {
              await loadCampaign();
              break;
            }
          }

          if (data.rateLimited) {
            const waitSec = Number(data.retryAfterSeconds) || 25;
            setNotice(
              `Gemini rate limit reached — cooling down for ${waitSec}s before automatically resuming...`
            );
            await new Promise((r) => setTimeout(r, waitSec * 1000));
            setNotice(null);
          } else if (!data.didWork) {
            await new Promise((r) => setTimeout(r, 1000));
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : "Tick request failed");
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
      tickActiveRef.current = false;
    }

    runTickLoop();

    return () => {
      cancelled = true;
      tickActiveRef.current = false;
    };
  }, [campaign?.status, campaignId, loadCampaign]);

  async function handleStart(
    rerun = false,
    fromStage?: "clean" | "company_fit" | "title_fit"
  ) {
    setActionLoading(true);
    setError(null);
    setNotice(rerun ? "Resetting and starting qualification..." : "Starting qualification...");
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rerun,
          ...(fromStage ? { fromStage } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice(null);
        setError(data.error ?? "Failed to start processing");
        return;
      }
      if (data.progress) setProgress(data.progress);
      setNotice(null);
      await loadCampaign();
    } catch (err) {
      setNotice(null);
      setError(err instanceof Error ? err.message : "Failed to start processing");
    } finally {
      setActionLoading(false);
    }
  }

  async function handlePause() {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/pause`, {
        method: "POST",
      });
      if (res.ok) {
        setNotice("Processing paused after current batch.");
        await loadCampaign();
      }
    } finally {
      setActionLoading(false);
    }
  }

  async function handleResume() {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/resume`, {
        method: "POST",
      });
      if (res.ok) {
        setNotice("Resuming qualification pipeline...");
        await loadCampaign();
      }
    } finally {
      setActionLoading(false);
    }
  }

  async function handleSavePrompts(
    rerunAfterSave = false,
    fromStage?: "clean" | "company_fit" | "title_fit"
  ) {
    setSavingPrompts(true);
    setError(null);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/prompts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyPrompt: companyPromptDraft,
          titlePrompt: titlePromptDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to save prompts");
      setCampaign(data.campaign);
      setNotice("Prompts saved.");
      if (rerunAfterSave) {
        await handleStart(true, fromStage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSavingPrompts(false);
    }
  }

  async function handleApplyPromptLab(type: "company" | "title") {
    await handleSavePrompts(
      true,
      type === "company" ? "company_fit" : "title_fit"
    );
  }

  async function handleUploadAdditionalCsv(file: File) {
    setUploadingFile(true);
    setError(null);
    try {
      const result = await uploadCsvInChunks(campaignId, file);
      setNotice(`Imported ${result.rowsUploaded.toLocaleString()} rows from ${file.name}.`);
      await loadCampaign();
    } catch (err) {
      setError(err instanceof Error ? err.message : "CSV upload failed");
    } finally {
      setUploadingFile(false);
    }
  }

  async function handleUploadIcpPdf(file: File) {
    setUploadingFile(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/campaigns/${campaignId}/icp`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "ICP PDF upload failed");
      setNotice(
        data.warning ?? "ICP PDF extracted and qualification prompts generated."
      );
      await loadCampaign();
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF upload failed");
    } finally {
      setUploadingFile(false);
    }
  }

  if (loading) {
    return (
      <AppShell breadcrumb="Campaign">
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
          Loading campaign...
        </div>
      </AppShell>
    );
  }

  if (!campaign || !progress) {
    return (
      <AppShell breadcrumb="Not found">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-xs text-rose-700">
          {error ?? "Campaign not found."}
        </div>
      </AppShell>
    );
  }

  const counts = progress.counts;
  const pct = computeProgressPercent(progress);
  const currentStageIndex = STAGES.findIndex((s) => s.key === progress.stage);
  const retainedPct =
    counts.totalImported > 0
      ? ((counts.remainingAfterPreprocessing / counts.totalImported) * 100).toFixed(1)
      : "0.0";
  const qualifiedPct =
    counts.totalImported > 0
      ? ((counts.qualified / counts.totalImported) * 100).toFixed(1)
      : "0.0";

  return (
    <AppShell breadcrumb={campaign.name}>
      <Link
        href="/"
        className="mb-5 inline-flex items-center gap-2 text-xs font-medium text-slate-500 hover:text-slate-900"
      >
        <ChevronLeft size={15} />
        All campaigns
      </Link>

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[25px] font-semibold tracking-tight">
              {campaign.name}
            </h1>
            <StatusBadge value={progress.status} />
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            Stage: <span className="font-semibold text-slate-700">{progress.stage}</span>{" "}
            · {counts.totalImported.toLocaleString()} imported ·{" "}
            {counts.qualified.toLocaleString()} qualified
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(progress.status === "draft" || progress.status === "failed") && (
            <button
              type="button"
              onClick={() => handleStart(false)}
              disabled={actionLoading || counts.totalImported === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
            >
              <Play size={14} />
              {actionLoading ? "Starting..." : "Start qualification"}
            </button>
          )}
          {progress.status === "completed" && (
            <button
              type="button"
              onClick={() => handleStart(true)}
              disabled={actionLoading || counts.totalImported === 0}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw size={14} />
              {actionLoading ? "Restarting..." : "Re-run"}
            </button>
          )}
          {progress.status === "processing" && (
            <button
              type="button"
              onClick={handlePause}
              disabled={actionLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
            >
              <Pause size={14} />
              Pause
            </button>
          )}
          {progress.status === "paused" && (
            <button
              type="button"
              onClick={handleResume}
              disabled={actionLoading}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Play size={14} />
              {actionLoading ? "Resuming..." : "Resume"}
            </button>
          )}
          <a
            href={`/api/campaigns/${campaignId}/export?scope=qualified`}
            className="inline-flex items-center gap-2 rounded-lg bg-[#172554] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#1e3a8a]"
          >
            <ArrowDownToLine size={14} />
            Export CSV
          </a>
        </div>
      </div>

      {notice && (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}

      {(error || progress.error) && (
        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">Pipeline notice</p>
            <p className="mt-0.5">{error ?? progress.error}</p>
          </div>
        </div>
      )}

      {/* Live Processing Stepper & Progress Panel */}
      {(progress.status === "processing" ||
        progress.status === "paused" ||
        progress.status === "failed") && (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <Activity
                size={16}
                className={
                  progress.status === "processing"
                    ? "animate-pulse text-blue-600"
                    : "text-amber-600"
                }
              />
              <h2 className="text-sm font-semibold">
                {progress.status === "processing"
                  ? "Qualification in progress"
                  : progress.status === "paused"
                    ? "Qualification paused (safe to resume anytime)"
                    : "Qualification halted on error"}
              </h2>
            </div>
            <span className="text-lg font-semibold tabular-nums text-slate-900">
              {pct}%
            </span>
          </div>

          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-blue-600 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>

          {/* Stepper */}
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {STAGES.map((st, idx) => {
              const isDone =
                progress.status === "completed" || idx < currentStageIndex;
              const isActive =
                progress.status !== "completed" && idx === currentStageIndex;
              return (
                <div
                  key={st.key}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                    isDone
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : isActive
                        ? "border-blue-200 bg-blue-50 text-blue-800"
                        : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                >
                  <span
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
                      isDone
                        ? "bg-emerald-600 text-white"
                        : isActive
                          ? "bg-blue-600 text-white"
                          : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {isDone ? <Check size={11} /> : idx + 1}
                  </span>
                  <span>{st.label}</span>
                </div>
              );
            })}
          </div>

          {/* Live Counters */}
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <div>
              <p className="text-[11px] text-slate-400">Imported</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums">
                {counts.totalImported.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">After cleaning</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums">
                {counts.remainingAfterPreprocessing.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Companies scored</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums">
                {counts.uniqueCompaniesScored.toLocaleString()} /{" "}
                {counts.uniqueCompaniesTotal.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Titles scored</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums">
                {counts.uniqueTitlesScored.toLocaleString()} /{" "}
                {counts.uniqueTitlesTotal.toLocaleString()}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Tabs */}
      <div className="mt-7 flex gap-6 border-b border-slate-200">
        {(["Overview", "Prompts", "Files", "Leads"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-1 pb-3 text-xs font-semibold transition ${
              tab === t
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* OVERVIEW TAB */}
      {tab === "Overview" && (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <OverviewStat
              label="Imported leads"
              value={counts.totalImported.toLocaleString()}
              note="CSV rows"
              icon={Users}
            />
            <OverviewStat
              label="After preprocessing"
              value={counts.remainingAfterPreprocessing.toLocaleString()}
              note={`${retainedPct}% retained`}
              icon={ListChecks}
            />
            <OverviewStat
              label="Company fit"
              value={counts.companyFit.toLocaleString()}
              note={`${counts.uniqueCompaniesTotal.toLocaleString()} unique companies`}
              icon={Building2}
            />
            <OverviewStat
              label="Qualified leads"
              value={counts.qualified.toLocaleString()}
              note={`${qualifiedPct}% of total`}
              icon={Check}
            />
          </div>

          <div className="mt-6 grid gap-5 xl:grid-cols-[1.25fr_.75fr]">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold">Qualification pipeline</h2>
              <p className="mt-1 text-xs text-slate-500">
                Lead survival across each qualification stage
              </p>
              <div className="mt-6 space-y-5">
                {[
                  ["Imported", counts.totalImported],
                  ["Preprocessing passed", counts.remainingAfterPreprocessing],
                  ["Company fit", counts.companyFit],
                  ["Title fit", counts.titleFit],
                  ["Final qualified", counts.qualified],
                ].map(([label, val]) => {
                  const num = Number(val);
                  const barPct =
                    counts.totalImported > 0
                      ? ((num / counts.totalImported) * 100).toFixed(1)
                      : "0.0";
                  return (
                    <div key={String(label)}>
                      <div className="mb-2 flex justify-between text-xs">
                        <span className="font-medium text-slate-700">
                          {label}
                        </span>
                        <span className="tabular-nums text-slate-500">
                          {num.toLocaleString()}{" "}
                          <span className="ml-2 text-slate-400">{barPct}%</span>
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-[#315bd6]"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold">Processing breakdown</h2>
              <p className="mt-1 text-xs text-slate-500">
                Exact counts for every drop reason and check
              </p>
              <div className="mt-4 divide-y divide-slate-100">
                {[
                  ["Total imported", counts.totalImported],
                  ["Dropped: blank email", counts.droppedBlankEmail],
                  ["Dropped: malformed email", counts.droppedMalformedEmail],
                  ["Dropped: duplicate email", counts.droppedDuplicateEmail],
                  ["Remaining after preprocessing", counts.remainingAfterPreprocessing],
                  ["Company fit", counts.companyFit],
                  ["Company no-fit", counts.companyNoFit],
                  ["Title fit", counts.titleFit],
                  ["Title no-fit", counts.titleNoFit],
                  ["Dropped: personal email", counts.droppedPersonalEmail],
                  ["Dropped: domain mismatch", counts.droppedDomainMismatch],
                  ["Final qualified leads", counts.qualified],
                ].map(([label, value]) => (
                  <div
                    key={String(label)}
                    className="flex items-center justify-between py-2.5"
                  >
                    <span className="text-xs text-slate-600">{label}</span>
                    <span className="text-xs font-semibold tabular-nums text-slate-900">
                      {Number(value).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}

      {/* PROMPTS TAB */}
      {tab === "Prompts" && (
        <div className="mt-6 space-y-5">
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Company-fit prompt</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Evaluates unique companies on industry, size, geography, and description
                  </p>
                </div>
                <Sparkles size={15} className="text-blue-600" />
              </div>
              <textarea
                rows={10}
                value={companyPromptDraft}
                onChange={(e) => setCompanyPromptDraft(e.target.value)}
                className="mt-4 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-6 text-slate-700 outline-none focus:border-blue-400 focus:bg-white"
              />
              <PromptLabPanel
                campaignId={campaignId}
                type="company"
                promptValue={companyPromptDraft}
                isProcessing={progress.status === "processing"}
                hasScoredData={counts.uniqueCompaniesScored > 0}
                onApplyAndRerun={handleApplyPromptLab}
              />
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Title-fit prompt</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Evaluates unique titles on company-fit leads for seniority and function
                  </p>
                </div>
                <Sparkles size={15} className="text-blue-600" />
              </div>
              <textarea
                rows={10}
                value={titlePromptDraft}
                onChange={(e) => setTitlePromptDraft(e.target.value)}
                className="mt-4 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-6 text-slate-700 outline-none focus:border-blue-400 focus:bg-white"
              />
              <PromptLabPanel
                campaignId={campaignId}
                type="title"
                promptValue={titlePromptDraft}
                isProcessing={progress.status === "processing"}
                hasScoredData={counts.uniqueTitlesScored > 0}
                onApplyAndRerun={handleApplyPromptLab}
              />
            </section>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={savingPrompts}
              onClick={() => handleSavePrompts(false)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Save size={14} />
              Save prompts
            </button>
            <button
              type="button"
              disabled={
                savingPrompts ||
                progress.status === "processing" ||
                counts.totalImported === 0
              }
              onClick={() => handleSavePrompts(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#172554] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
            >
              <RotateCcw size={14} />
              Save & Re-run qualification
            </button>
          </div>

          {(campaign.promptsUsedCompany || campaign.promptsUsedTitle) && (
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold">
                Snapshot: prompts used in last run
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Captured at job start so lead results remain auditable even if drafts are edited later.
              </p>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="rounded-lg bg-slate-50 p-4 text-xs leading-6 text-slate-600 whitespace-pre-wrap">
                  <p className="mb-1.5 font-semibold text-slate-800">Company prompt used</p>
                  {campaign.promptsUsedCompany}
                </div>
                <div className="rounded-lg bg-slate-50 p-4 text-xs leading-6 text-slate-600 whitespace-pre-wrap">
                  <p className="mb-1.5 font-semibold text-slate-800">Title prompt used</p>
                  {campaign.promptsUsedTitle}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* FILES TAB */}
      {tab === "Files" && (
        <div className="mt-6 space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold">Campaign source files</h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <FileSpreadsheet className="shrink-0 text-emerald-600" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">
                      {campaign.csvFileName ?? "No CSV uploaded yet"}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {counts.totalImported.toLocaleString()} rows imported
                    </p>
                  </div>
                </div>
                <label className="cursor-pointer rounded-md border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">
                  {uploadingFile ? "Uploading..." : "Upload CSV"}
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    disabled={uploadingFile}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadAdditionalCsv(f);
                    }}
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="shrink-0 text-rose-500" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">
                      {campaign.icpFileName ?? "No ICP PDF uploaded yet"}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {campaign.icpText
                        ? `${campaign.icpText.length.toLocaleString()} chars extracted`
                        : "Upload PDF to generate prompts"}
                    </p>
                  </div>
                </div>
                <label className="cursor-pointer rounded-md border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">
                  {uploadingFile ? "Processing..." : "Upload PDF"}
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    disabled={uploadingFile}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadIcpPdf(f);
                    }}
                  />
                </label>
              </div>
            </div>

            {campaign.icpText && (
              <div className="mt-5">
                <p className="mb-2 text-xs font-semibold text-slate-700">
                  Extracted ICP text
                </p>
                <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-[11px] leading-5 text-slate-600">
                  {campaign.icpText}
                </pre>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold">
              Import errors ({counts.importErrors.toLocaleString()})
            </h3>
            {importErrors.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No CSV parse errors recorded for this campaign.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Message</th>
                      <th className="px-3 py-2">Raw</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {importErrors.map((err) => (
                      <tr key={err.id}>
                        <td className="px-3 py-2 tabular-nums">
                          {err.rowIndex ?? "—"}
                        </td>
                        <td className="px-3 py-2 text-rose-700">{err.message}</td>
                        <td className="px-3 py-2 text-slate-500">
                          {err.rawLine ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* LEADS TAB */}
      {tab === "Leads" && (
        <div className="mt-6 space-y-4">
          {(promptsUsed.companyPrompt || promptsUsed.titlePrompt) && (
            <details className="rounded-xl border border-slate-200 bg-white p-4">
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                View prompts used to produce these results
              </summary>
              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                <div className="rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-600 whitespace-pre-wrap">
                  <p className="mb-1 font-semibold text-slate-800">Company fit prompt</p>
                  {promptsUsed.companyPrompt}
                </div>
                <div className="rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-600 whitespace-pre-wrap">
                  <p className="mb-1 font-semibold text-slate-800">Title fit prompt</p>
                  {promptsUsed.titlePrompt}
                </div>
              </div>
            </details>
          )}

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h3 className="text-sm font-semibold">
                  Leads ({leadsTotal.toLocaleString()})
                </h3>
                <p className="mt-1 text-[11px] text-slate-500">
                  Cleaned names, company/title fit decisions, and post-fit status.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    value={leadSearch}
                    onChange={(e) => {
                      setLeadSearch(e.target.value);
                      setLeadsPage(1);
                    }}
                    placeholder="Search leads..."
                    className="h-9 rounded-lg border border-slate-200 pl-9 pr-3 text-xs outline-none focus:border-blue-400"
                  />
                </div>

                <select
                  value={leadStatusFilter}
                  onChange={(e) => {
                    setLeadStatusFilter(e.target.value);
                    setLeadsPage(1);
                  }}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600"
                >
                  <option value="all">All statuses</option>
                  <option value="qualified">Qualified</option>
                  <option value="dropped">Dropped</option>
                  <option value="pending">Pending</option>
                </select>

                <select
                  value={companyFitFilter}
                  onChange={(e) => {
                    setCompanyFitFilter(e.target.value);
                    setLeadsPage(1);
                  }}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600"
                >
                  <option value="all">Company: All</option>
                  <option value="fit">Company: Fit</option>
                  <option value="no_fit">Company: No fit</option>
                </select>

                <select
                  value={titleFitFilter}
                  onChange={(e) => {
                    setTitleFitFilter(e.target.value);
                    setLeadsPage(1);
                  }}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-600"
                >
                  <option value="all">Title: All</option>
                  <option value="fit">Title: Fit</option>
                  <option value="no_fit">Title: No fit</option>
                </select>

                <a
                  href={`/api/campaigns/${campaignId}/export?scope=qualified`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowDownToLine size={14} />
                  Export qualified
                </a>
                <a
                  href={`/api/campaigns/${campaignId}/export?scope=all`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Export all
                </a>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left">
                <thead className="bg-slate-50">
                  <tr className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="px-4 py-3 w-8">
                      <input
                        type="checkbox"
                        checked={
                          leads.length > 0 &&
                          leads.every((l) => selectedLeadIds.has(l.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedLeadIds(new Set(leads.map((l) => l.id)));
                          } else {
                            setSelectedLeadIds(new Set());
                          }
                        }}
                      />
                    </th>
                    <th className="px-4 py-3">Lead</th>
                    <th className="px-4 py-3">Company</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Company fit</th>
                    <th className="px-4 py-3">Title fit</th>
                    <th className="px-4 py-3">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leadsLoading ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="p-8 text-center text-xs text-slate-400"
                      >
                        Loading leads...
                      </td>
                    </tr>
                  ) : leads.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="p-8 text-center text-xs text-slate-400"
                      >
                        No leads match the current filters.
                      </td>
                    </tr>
                  ) : (
                    leads.map((l) => {
                      const displayFirst = l.cleanFirstName || l.firstName || "";
                      const displayName =
                        `${displayFirst} ${l.lastName ?? ""}`.trim() || "—";
                      const displayCompany =
                        l.cleanCompanyName || l.companyName || "—";

                      return (
                        <tr key={l.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={selectedLeadIds.has(l.id)}
                              onChange={(e) => {
                                const next = new Set(selectedLeadIds);
                                if (e.target.checked) next.add(l.id);
                                else next.delete(l.id);
                                setSelectedLeadIds(next);
                              }}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-xs font-semibold text-slate-800">
                              {displayName}
                            </p>
                            <p className="mt-0.5 text-[10px] text-slate-400">
                              {l.title ?? "No title"}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-xs text-slate-700">
                              {displayCompany}
                            </p>
                            <p className="mt-0.5 text-[10px] text-slate-400">
                              {l.companyDomain ?? "—"}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {l.email ?? "—"}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge value={l.companyFit} />
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge value={l.titleFit} />
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge value={l.dropReason ?? l.status} />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
              <p className="text-[11px] text-slate-400">
                Page {leadsPage} of {leadsTotalPages} ({leadsTotal.toLocaleString()} leads)
                {selectedLeadIds.size > 0 &&
                  ` · ${selectedLeadIds.size} selected`}
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={leadsPage <= 1}
                  onClick={() => setLeadsPage((p) => Math.max(1, p - 1))}
                  className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="px-2 text-xs font-medium tabular-nums text-slate-600">
                  {leadsPage}
                </span>
                <button
                  type="button"
                  disabled={leadsPage >= leadsTotalPages}
                  onClick={() =>
                    setLeadsPage((p) => Math.min(leadsTotalPages, p + 1))
                  }
                  className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}

function OverviewStat({
  label,
  value,
  note,
  icon: Icon,
}: {
  label: string;
  value: string;
  note: string;
  icon: React.ComponentType<{ size?: number }>;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,.03)]">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <span className="rounded-lg bg-slate-50 p-2 text-slate-500">
          <Icon size={16} />
        </span>
      </div>
      <div className="mt-3 flex items-end justify-between">
        <p className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
          {value}
        </p>
        <p className="text-[11px] text-slate-400">{note}</p>
      </div>
    </div>
  );
}
