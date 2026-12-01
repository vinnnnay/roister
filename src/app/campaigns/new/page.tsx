"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  FileSpreadsheet,
  FileText,
  Loader2,
  Sparkles,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { uploadCsvInChunks } from "@/lib/csv/client-upload";

function DropZone({
  title,
  hint,
  accept,
  file,
  setFile,
  icon,
  disabled,
}: {
  title: string;
  hint: string;
  accept: string;
  file: File | null;
  setFile: (f: File | null) => void;
  icon: "csv" | "pdf";
  disabled?: boolean;
}) {
  const [dragging, setDragging] = useState(false);

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (disabled) return;
        const dropped = e.dataTransfer.files?.[0];
        if (dropped) setFile(dropped);
      }}
      className={`block ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      <span className="mb-2 block text-xs font-semibold text-slate-700">
        {title}
      </span>
      <div
        className={`flex items-center gap-3 rounded-lg border border-dashed p-4 transition ${
          dragging
            ? "border-blue-500 bg-blue-50/50"
            : "border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-blue-50/30"
        }`}
      >
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-white text-slate-500 shadow-sm">
          {icon === "csv" ? (
            <FileSpreadsheet size={18} className="text-emerald-600" />
          ) : (
            <FileText size={18} className="text-rose-500" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-slate-700">
            {file ? file.name : "Choose a file or drag it here"}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {file ? `${(file.size / 1024).toFixed(1)} KB` : hint}
          </p>
        </div>
        <span className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600">
          Browse
        </span>
      </div>
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        className="hidden"
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
      />
    </label>
  );
}

export default function NewCampaignPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [icpFile, setIcpFile] = useState<File | null>(null);
  const [autoStart, setAutoStart] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [uploadPct, setUploadPct] = useState(0);
  const [rowsUploaded, setRowsUploaded] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;

    setSubmitting(true);
    setError(null);
    setUploadPct(0);
    setRowsUploaded(0);

    try {
      setStatusMessage("Creating campaign...");
      const createRes = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const createData = await createRes.json();
      if (!createRes.ok) {
        throw new Error(createData.error ?? "Failed to create campaign");
      }

      const campaignId: string = createData.campaign.id;

      if (csvFile) {
        setStatusMessage(`Streaming ${csvFile.name} in 1,000-row chunks...`);
        await uploadCsvInChunks(campaignId, csvFile, (p) => {
          setRowsUploaded(p.rowsUploaded);
          const pct =
            p.totalBytes > 0
              ? Math.min(100, Math.round((p.bytesRead / p.totalBytes) * 100))
              : 100;
          setUploadPct(pct);
        });
      }

      if (icpFile) {
        setStatusMessage("Extracting ICP text and generating fit prompts...");
        const formData = new FormData();
        formData.append("file", icpFile);
        const icpRes = await fetch(`/api/campaigns/${campaignId}/icp`, {
          method: "POST",
          body: formData,
        });
        const icpData = await icpRes.json();
        if (!icpRes.ok) {
          throw new Error(icpData.error ?? "Failed to process ICP PDF");
        }
      }

      if (autoStart && csvFile) {
        setStatusMessage("Starting qualification pipeline...");
        const startRes = await fetch(`/api/campaigns/${campaignId}/start`, {
          method: "POST",
        });
        if (!startRes.ok) {
          const startErr = await startRes.json().catch(() => ({}));
          throw new Error(startErr.error ?? "Failed to start processing");
        }
      }

      router.push(`/campaigns/${campaignId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Creation failed");
      setSubmitting(false);
    }
  }

  return (
    <AppShell breadcrumb="Create campaign">
      <Link
        href="/"
        className="mb-5 inline-flex items-center gap-2 text-xs font-medium text-slate-500 hover:text-slate-900"
      >
        <ChevronLeft size={15} />
        All campaigns
      </Link>

      <div className="mx-auto max-w-2xl">
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-6 py-5">
            <h1 className="text-lg font-semibold text-slate-900">
              Create a campaign
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Name your campaign, upload your prospect CSV and Ideal Customer
              Profile PDF, and roister will generate editable qualification prompts.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5 px-6 py-6">
            <label className="block">
              <span className="mb-2 block text-xs font-semibold text-slate-700">
                Campaign name <span className="text-rose-500">*</span>
              </span>
              <input
                required
                disabled={submitting}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. US SaaS – Series A/B"
                className="h-10 w-full rounded-lg border border-slate-200 px-3 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50 disabled:bg-slate-50"
              />
            </label>

            <DropZone
              title="Upload leads CSV"
              hint="Streamed in 1,000-row chunks — handles 30k+ rows cleanly"
              accept=".csv,text/csv"
              file={csvFile}
              setFile={setCsvFile}
              icon="csv"
              disabled={submitting}
            />

            <DropZone
              title="Upload ICP PDF"
              hint="Ideal Customer Profile document used to auto-generate prompts"
              accept=".pdf,application/pdf"
              file={icpFile}
              setFile={setIcpFile}
              icon="pdf"
              disabled={submitting}
            />

            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={autoStart}
                disabled={submitting}
                onChange={(e) => setAutoStart(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>
                Start qualification immediately after upload (otherwise review
                generated prompts first)
              </span>
            </label>

            {submitting && (
              <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4">
                <div className="flex items-center justify-between text-xs font-semibold text-blue-900">
                  <span className="flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin" />
                    {statusMessage}
                  </span>
                  {csvFile && (
                    <span className="tabular-nums">
                      {rowsUploaded.toLocaleString()} rows ({uploadPct}%)
                    </span>
                  )}
                </div>
                {csvFile && (
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-blue-100">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all"
                      style={{ width: `${uploadPct}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-slate-100 pt-4">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Sparkles size={13} className="text-blue-500" />
                Saved as draft until processing starts
              </div>
              <div className="flex gap-2">
                <Link
                  href="/"
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </Link>
                <button
                  type="submit"
                  disabled={submitting || !name.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#172554] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1e3a8a] disabled:opacity-50"
                >
                  {submitting ? "Uploading..." : "Create campaign"}
                  {!submitting && <ArrowRight size={13} />}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
