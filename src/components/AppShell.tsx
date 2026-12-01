"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ChevronRight,
  LayoutDashboard,
  MoreHorizontal,
  Plus,
  Zap,
} from "lucide-react";

export function AppShell({
  breadcrumb,
  children,
}: {
  breadcrumb: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  const navItems = [
    { label: "Campaigns", href: "/", icon: LayoutDashboard, active: pathname === "/" || pathname.startsWith("/campaigns/") && pathname !== "/campaigns/new" },
    { label: "New campaign", href: "/campaigns/new", icon: Plus, active: pathname === "/campaigns/new" },
  ];

  return (
    <div className="min-h-screen bg-[#f7f8fa] text-slate-900 antialiased">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[232px] flex-col border-r border-slate-800 bg-[#111827] text-slate-300 md:flex">
        <Link
          href="/"
          className="flex h-[68px] items-center gap-3 border-b border-white/10 px-6"
        >
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-[#d9f27a] text-[#18212b]">
            <Zap size={18} fill="currentColor" />
          </div>
          <span className="text-[19px] font-bold tracking-tight text-white">
            roister<span className="text-[#d9f27a]">.</span>
          </span>
          <span className="ml-auto rounded border border-white/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
            Beta
          </span>
        </Link>

        <div className="px-4 pt-7">
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.14em] text-slate-500">
            Workspace
          </p>
          {navItems.map(({ label, href, icon: Icon, active }) => (
            <Link
              key={href}
              href={href}
              className={`mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition ${
                active
                  ? "bg-white/10 text-white"
                  : "text-slate-400 hover:bg-white/5 hover:text-white"
              }`}
            >
              <Icon size={17} />
              {label}
            </Link>
          ))}
        </div>

        <div className="mt-8 px-4">
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.14em] text-slate-500">
            Pipeline
          </p>
          <div className="rounded-lg border border-white/10 bg-white/5 p-3 text-[11px] leading-5 text-slate-400">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-200">
              <Activity size={13} className="text-[#d9f27a]" />
              Batch State Machine
            </div>
            Chunked CSV import, SQL dedupe, ICP fit scoring, and domain validation.
          </div>
        </div>

        <div className="mt-auto border-t border-white/10 p-4">
          <div className="flex items-center gap-3 rounded-lg p-2">
            <div className="grid h-8 w-8 place-items-center rounded-full bg-[#dce5f2] text-xs font-bold text-slate-700">
              VK
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-white">
                Workspace
              </p>
              <p className="truncate text-[10px] text-slate-500">
                Lead qualification
              </p>
            </div>
            <MoreHorizontal size={17} />
          </div>
        </div>
      </aside>

      <main className="md:pl-[232px]">
        <header className="sticky top-0 z-10 flex h-[68px] items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur md:px-8">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Link href="/" className="hover:text-slate-700">
              Workspace
            </Link>
            <ChevronRight size={13} />
            <span className="font-semibold text-slate-700">{breadcrumb}</span>
          </div>
          <div className="flex items-center gap-3 md:hidden">
            <Link
              href="/campaigns/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#172554] px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus size={14} /> New
            </Link>
          </div>
        </header>

        <div className="mx-auto max-w-[1440px] px-5 py-8 md:px-8">
          {children}
        </div>
      </main>
    </div>
  );
}
