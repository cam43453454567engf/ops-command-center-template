"use client";

import { useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BarChart3,
  Sun,
  Users,
  BookOpen,
  ClipboardCheck,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/command-center/utils";
import { DashboardView } from "./views/DashboardView";
import { MyDayView } from "./views/MyDayView";
import { PeopleView } from "./views/PeopleView";
import { ReviewView } from "./views/ReviewView";
import { ArchiveView } from "./views/ArchiveView";

type TabKey = "dashboard" | "my-day" | "people" | "review" | "completed";

interface TabConfig {
  key: TabKey;
  label: string;
  icon: LucideIcon;
  iconColor: string;
  activeText: string;
  activeBorder: string;
  activeBg: string;
}

const TABS: TabConfig[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    icon: BarChart3,
    iconColor: "text-blue-400",
    activeText: "text-blue-300",
    activeBorder: "border-blue-500",
    activeBg: "bg-blue-500/10",
  },
  {
    key: "my-day",
    label: "My Day",
    icon: Sun,
    iconColor: "text-amber-400",
    activeText: "text-amber-300",
    activeBorder: "border-amber-500",
    activeBg: "bg-amber-500/10",
  },
  {
    key: "people",
    label: "People",
    icon: Users,
    iconColor: "text-cyan-400",
    activeText: "text-cyan-300",
    activeBorder: "border-cyan-500",
    activeBg: "bg-cyan-500/10",
  },
  {
    key: "review",
    label: "Review",
    icon: BookOpen,
    iconColor: "text-violet-400",
    activeText: "text-violet-300",
    activeBorder: "border-violet-500",
    activeBg: "bg-violet-500/10",
  },
  {
    key: "completed",
    label: "Completed",
    icon: ClipboardCheck,
    iconColor: "text-emerald-400",
    activeText: "text-emerald-300",
    activeBorder: "border-emerald-500",
    activeBg: "bg-emerald-500/10",
  },
];

const VALID_TABS: ReadonlySet<TabKey> = new Set<TabKey>([
  "dashboard",
  "my-day",
  "people",
  "review",
  "completed",
]);

function isTabKey(value: string | null): value is TabKey {
  return value !== null && VALID_TABS.has(value as TabKey);
}

export function CommandCenter() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawTab = searchParams.get("tab");
  const activeTab: TabKey = isTabKey(rawTab) ? rawTab : "dashboard";

  const setTab = useCallback(
    (key: TabKey) => {
      const params = new URLSearchParams(searchParams.toString());
      if (key === "dashboard") {
        params.delete("tab");
      } else {
        params.set("tab", key);
      }
      const query = params.toString();
      router.replace(query ? `/ops?${query}` : "/ops");
    },
    [router, searchParams]
  );

  const activeView = useMemo(() => {
    switch (activeTab) {
      case "dashboard":
        return <DashboardView />;
      case "my-day":
        return <MyDayView />;
      case "people":
        return <PeopleView />;
      case "review":
        return <ReviewView />;
      case "completed":
        return <ArchiveView />;
    }
  }, [activeTab]);

  return (
    <div className="min-h-screen bg-surface-base text-text-primary">
      {/* Sticky tab strip */}
      <div className="sticky top-0 z-30 bg-surface-base/95 backdrop-blur border-b border-border-default">
        <div className="max-w-[1200px] mx-auto px-6">
          <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Ops sections">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setTab(tab.key)}
                  className={cn(
                    "flex items-center gap-2 px-3 py-3 text-xs font-medium transition-all border-b-2 -mb-px whitespace-nowrap",
                    active
                      ? cn(tab.activeText, tab.activeBorder, tab.activeBg)
                      : "text-text-muted border-transparent hover:text-text-primary hover:bg-surface-hover"
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon size={14} className={active ? tab.activeText : tab.iconColor} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Active view */}
      <div>{activeView}</div>
    </div>
  );
}
