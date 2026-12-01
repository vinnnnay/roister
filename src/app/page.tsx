"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Check,
  FileSpreadsheet,
  LayoutDashboard,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";

interface CampaignRow {
  id: string;
  name: string;
  status: string;
  stage: string;
  csvFileName: string | null;
  icpFileName: string | null;
  createdAt: string;
  updatedAt: string;
  totalLeads: number;
  qualifiedLeads: number;
}

function StatCard({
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

export default function DashboardPage() {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  async function loadCampaigns() {
    try {
      setError(null);
      const res = await fetch("/api/campaigns", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to fetch campaigns");
      setCampaigns(data.campaigns ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load campaigns");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCampaigns();
  }, []);

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Delete campaign "${name}" and all its leads?`)) return;
    const res = await fetch(`/api/campaigns/${id}`, { method: "DELETE" });
    if (res.ok) {
      setCampaigns((prev) => prev.filter((c) => c.id !== id));
    }
  }

  const filtered = useMemo(() => {
    return campaigns.filter((c) => {
      const matchesQuery = `${c.name} ${c.csvFileName ?? ""} ${c.icpFileName ?? ""}`
        .toLowerCase()
        .includes(query.toLowerCase());
      const matchesStatus = statusFilter === "all" || c.status === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [campaigns, query, statusFilter]);

  const totals = useMemo(() => {
    const totalLeads = campaigns.reduce((acc, c) => acc + c.totalLeads, 0);
    const qualifiedLeads = campaigns.reduce((acc, c) => acc + c.qualifiedLeads, 0);
    const activeCount = campaigns.filter((c) => c.status === "processing").length;
    return { totalLeads, qualifiedLeads, activeCount };
  }, [campaigns]);

  return (
    <AppShell breadcrumb="Campaigns">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.13em] text-blue-700">
            Outbound workspace
          </p>
          <h1 className="mt-2 text-[28px] font-semibold tracking-tight">
            Campaigns
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Build, qualify, and manage your prospect lists against your ICP.
          </p>
        </div>
        <Link
          href="/campaigns/new"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#172554] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#1e3a8a]"
        >
          <Plus size={15} />
          Create campaign
        </Link>
      </div>

      <div className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total campaigns"
          value={campaigns.length.toLocaleString()}
          note="In this workspace"
          icon={LayoutDashboard}
        />
        <StatCard
          label="Leads imported"
          value={totals.totalLeads.toLocaleString()}
          note="Across campaigns"
          icon={Users}
        />
        <StatCard
          label="Qualified leads"
          value={totals.qualifiedLeads.toLocaleString()}
          note={
            totals.totalLeads > 0
              ? `${((totals.qualifiedLeads / totals.totalLeads) * 100).toFixed(1)}% qualification`
              : "Ready for export"
          }
          icon={Check}
        />
        <StatCard
          label="Currently processing"
          value={totals.activeCount.toLocaleString()}
          note={totals.activeCount === 1 ? "1 active job" : `${totals.activeCount} active jobs`}
          icon={Activity}
        />
      </div>

      {error && (
        <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
          <p className="font-semibold">Database connection notice</p>
          <p className="mt-1">{error}</p>
        </div>
      )}

      <section className="mt-7 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,.03)]">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold">All campaigns</h2>
            <p className="mt-1 text-[11px] text-slate-500">
              Select a campaign to review prompts, live progress, and qualified leads.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search campaigns..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none placeholder:text-slate-400 focus:border-blue-400 sm:w-52"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 outline-none focus:border-blue-400"
            >
              <option value="all">All statuses</option>
              <option value="draft">Draft</option>
              <option value="processing">Processing</option>
              <option value="paused">Paused</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left">
            <thead className="bg-slate-50/80">
              <tr className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="px-5 py-3">Campaign name</th>
                <th className="px-5 py-3">Leads</th>
                <th className="px-5 py-3">Qualified</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Created</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs text-slate-400">
                    Loading campaigns...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-xs text-slate-500">
                    No campaigns found.{" "}
                    <Link
                      href="/campaigns/new"
                      className="font-semibold text-blue-700 hover:underline"
                    >
                      Create your first campaign
                    </Link>
                    .
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="transition hover:bg-slate-50/80">
                    <td className="px-5 py-4">
                      <Link
                        href={`/campaigns/${c.id}`}
                        className="flex items-center gap-3"
                      >
                        <div className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500">
                          <FileSpreadsheet size={16} />
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-slate-800 hover:text-blue-700">
                            {c.name}
                          </p>
                          <p className="mt-1 text-[10px] text-slate-400">
                            {c.csvFileName ?? "No CSV"} · {c.icpFileName ?? "No ICP PDF"}
                          </p>
                        </div>
                      </Link>
                    </td>
                    <td className="px-5 py-4 text-xs font-medium tabular-nums text-slate-700">
                      {c.totalLeads.toLocaleString()}
                    </td>
                    <td className="px-5 py-4 text-xs font-medium tabular-nums text-emerald-700">
                      {c.qualifiedLeads.toLocaleString()}
                    </td>
                    <td className="px-5 py-4">
                      <StatusBadge value={c.status} />
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-500">
                      {new Date(c.createdAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          href={`/campaigns/${c.id}`}
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          Open
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleDelete(c.id, c.name)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete campaign"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="mt-5 flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-4">
        <Sparkles size={17} className="mt-0.5 text-blue-600" />
        <div>
          <p className="text-xs font-semibold text-slate-800">
            A better list starts with a clear ICP
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-600">
            Upload your Ideal Customer Profile PDF and a leads CSV. roister streams
            chunks into PostgreSQL, deduplicates emails, evaluates company and title
            fit in batches, and validates domains before export.
          </p>
        </div>
      </div>
    </AppShell>
  );
}
