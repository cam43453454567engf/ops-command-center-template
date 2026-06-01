"use client";

import { Suspense, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, Users, type LucideIcon } from "lucide-react";
import { SopLibraryView } from "@/components/sops/SopLibraryView";
import { TeamRolesView } from "@/components/sops/TeamRolesView";

type TabKey = "library" | "team";

interface TabDef {
  key: TabKey;
  label: string;
  Icon: LucideIcon;
  accent: string;
  bg: string;
  ring: string;
}

const TABS: TabDef[] = [
  { key: "library", label: "SOPs",         Icon: BookOpen, accent: "text-blue-400",   bg: "bg-blue-500/10",   ring: "ring-blue-500/20" },
  { key: "team",    label: "Team & Roles", Icon: Users,    accent: "text-indigo-400", bg: "bg-indigo-500/10", ring: "ring-indigo-500/20" },
];

function parseTab(value: string | null): TabKey {
  if (value === "team") return "team";
  return "library";
}

function SopsShell() {
  const router = useRouter();
  const params = useSearchParams();
  const active = parseTab(params.get("tab"));

  const setTab = useCallback((key: TabKey) => {
    const next = new URLSearchParams(params.toString());
    if (key === "library") next.delete("tab");
    else next.set("tab", key);
    const qs = next.toString();
    router.replace(qs ? `/sops?${qs}` : "/sops", { scroll: false });
  }, [params, router]);

  const ActiveView = useMemo(() => {
    switch (active) {
      case "team": return <TeamRolesView />;
      default:     return <SopLibraryView />;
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

export default function SopsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <SopsShell />
    </Suspense>
  );
}
