import React from "react";

const STYLES: Record<string, string> = {
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  qualified: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  fit: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  processing: "bg-blue-50 text-blue-700 ring-blue-200",
  paused: "bg-amber-50 text-amber-700 ring-amber-200",
  pending: "bg-slate-100 text-slate-600 ring-slate-200",
  draft: "bg-slate-100 text-slate-600 ring-slate-200",
  failed: "bg-rose-50 text-rose-700 ring-rose-200",
  dropped: "bg-rose-50 text-rose-700 ring-rose-200",
  no_fit: "bg-rose-50 text-rose-700 ring-rose-200",
  personal_email: "bg-amber-50 text-amber-700 ring-amber-200",
  domain_mismatch: "bg-amber-50 text-amber-700 ring-amber-200",
};

const LABELS: Record<string, string> = {
  completed: "Completed",
  qualified: "Qualified",
  fit: "Fit",
  no_fit: "No fit",
  processing: "Processing",
  paused: "Paused",
  pending: "Pending",
  draft: "Draft",
  failed: "Failed",
  dropped: "Dropped",
  blank_email: "Blank email",
  malformed_email: "Malformed email",
  duplicate_email: "Duplicate email",
  company_no_fit: "Company no fit",
  title_no_fit: "Title no fit",
  personal_email: "Personal email",
  domain_mismatch: "Domain mismatch",
};

export function StatusBadge({ value }: { value: string | null | undefined }) {
  if (!value) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const key = value.toLowerCase();
  const style = STYLES[key] ?? "bg-slate-100 text-slate-600 ring-slate-200";
  const label = LABELS[key] ?? value;

  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-1 text-[11px] font-semibold ring-1 ring-inset ${style}`}
    >
      <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
