"use client";

import { Suspense, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Users, Brain, ClipboardCheck, MessageSquare, FileText, type LucideIcon } from "lucide-react";
import { SalesTeamOverview } from "@/components/sales/team/SalesTeamOverview";
import { AIROIAuditsView } from "@/components/sales/team/AIROIAuditsView";
import { CallGradingView } from "@/components/sales/team/CallGradingView";
import { CallCoachingView } from "@/components/sales/team/CallCoachingView";
import { EodReportsView } from "@/components/sales/team/EodReportsView";

type TabKey = "overview" | "eod" | "audits" | "grading" | "coaching";

interface TabDef {
  key: TabKey;
  label: string;
  Icon: LucideIcon;
  accent: string;
  bg: string;
  ring: string;
}

const TABS: TabDef[] = [
  { key: "overview", label: "Overview",       Icon: Users,          accent: "text-blue-400",    bg: "bg-blue-500/10",    ring: "ring-blue-500/20" },
  { key: "eod",      label: "EOD Reports",    Icon: FileText,       accent: "text-amber-400",   bg: "bg-amber-500/10",   ring: "ring-amber-500/20" },
  { key: "audits",   label: "AI ROI Audits",  Icon: Brain,          accent: "text-pink-400",    bg: "bg-pink-500/10",    ring: "ring-pink-500/20" },
  { key: "grading",  label: "Call Grading",   Icon: ClipboardCheck, accent: "text-cyan-400",    bg: "bg-cyan-500/10",    ring: "ring-cyan-500/20" },
  { key: "coaching", label: "Call Coaching",  Icon: MessageSquare,  accent: "text-emerald-400", bg: "bg-emerald-500/10", ring: "ring-emerald-500/20" },
];

function parseTab(value: string | null): TabKey {
  if (value === "eod" || value === "audits" || value === "grading" || value === "coaching") return value;
  return "overview";
}

function SalesTeamShell() {
  const router = useRouter();
  const params = useSearchParams();
  const active = parseTab(params.get("tab"));

  const setTab = useCallback((key: TabKey) => {
    const next = new URLSearchParams(params.toString());
    if (key === "overview") next.delete("tab");
    else next.set("tab", key);
    const qs = next.toString();
    router.replace(qs ? `/sales/team?${qs}` : "/sales/team", { scroll: false });
  }, [params, router]);

  const ActiveView = useMemo(() => {
    switch (active) {
      case "eod":      return <EodReportsView />;
      case "audits":   return <AIROIAuditsView />;
      case "grading":  return <CallGradingView />;
      case "coaching": return <CallCoachingView />;
      default:         return <SalesTeamOverview />;
    }
  }, [active]);

  return (
    <div className="min-h-screen">
      {/* Tab strip — sticky */}
      <div className="sticky top-0 z-30 bg-[#0a0c10]/90 backdrop-blur-md border-b border-gray-800/60">
        <div className="max-w-[1400px] mx-auto px-6 py-3 flex items-center gap-2 overflow-x-auto">
          {TABS.map((tab) => {
            const isActive = tab.key === active;
            const Icon = tab.Icon;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setTab(tab.key)}
                className={`group flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-150 whitespace-nowrap ${
                  isActive
                    ? `${tab.bg} ${tab.accent} ring-1 ${tab.ring}`
                    : "text-gray-400 hover:text-white hover:bg-white/5"
                }`}
              >
                <Icon
                  size={15}
                  className={`transition-transform duration-150 ${
                    isActive ? tab.accent : "text-gray-500 group-hover:scale-110"
                  }`}
                />
                <span className="tracking-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div>{ActiveView}</div>
    </div>
  );
}

export default function SalesTeamPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <SalesTeamShell />
    </Suspense>
  );
}
