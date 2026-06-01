"use client";

import { useMemo, useState } from "react";
import {
  ClipboardCheck,
  ChevronDown,
  ChevronRight,
  Target,
  Flame,
  Layers,
  Send,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/command-center/utils";
import {
  getCompletedItems,
  type CompletedItem,
  type CompletedSource,
} from "@/lib/command-center/data";

// ─── Preset types ───────────────────────────────────────

type PresetKey =
  | "this-week"
  | "last-week"
  | "this-month"
  | "last-30"
  | "this-quarter"
  | "all-time"
  | "custom";

const PRESETS: { key: PresetKey; label: string }[] = [
  { key: "this-week", label: "This Week" },
  { key: "last-week", label: "Last Week" },
  { key: "this-month", label: "This Month" },
  { key: "last-30", label: "Last 30 Days" },
  { key: "this-quarter", label: "This Quarter" },
  { key: "all-time", label: "All Time" },
  { key: "custom", label: "Custom" },
];

// ─── Source meta ────────────────────────────────────────

const SOURCE_META: Record<
  CompletedSource,
  {
    label: string;
    icon: LucideIcon;
    text: string;
    bg: string;
    chip: string;
    ring: string;
  }
> = {
  big3: {
    label: "Big 3",
    icon: Target,
    text: "text-rose-400",
    bg: "bg-rose-500/10",
    chip: "bg-rose-500/15 text-rose-300",
    ring: "ring-rose-500/30",
  },
  "quick-fire": {
    label: "Quick Fire",
    icon: Flame,
    text: "text-orange-400",
    bg: "bg-orange-500/10",
    chip: "bg-orange-500/15 text-orange-300",
    ring: "ring-orange-500/30",
  },
  "sprint-task": {
    label: "Sprint Task",
    icon: Layers,
    text: "text-cyan-400",
    bg: "bg-cyan-500/10",
    chip: "bg-cyan-500/15 text-cyan-300",
    ring: "ring-cyan-500/30",
  },
  delegation: {
    label: "Delegation",
    icon: Send,
    text: "text-violet-400",
    bg: "bg-violet-500/10",
    chip: "bg-violet-500/15 text-violet-300",
    ring: "ring-violet-500/30",
  },
  "key-result": {
    label: "Key Result",
    icon: TrendingUp,
    text: "text-emerald-400",
    bg: "bg-emerald-500/10",
    chip: "bg-emerald-500/15 text-emerald-300",
    ring: "ring-emerald-500/30",
  },
};

const ALL_SOURCES: CompletedSource[] = [
  "big3",
  "quick-fire",
  "sprint-task",
  "delegation",
  "key-result",
];

// ─── Local-date ISO helpers (avoid UTC drift) ───────────

function toLocalISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(d.getDate() + days);
  return out;
}

/** Returns the Monday of the week containing the given date. */
function mondayOf(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  const day = out.getDay(); // 0=Sun, 1=Mon, ...
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(out, diff);
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function startOfQuarter(d: Date): Date {
  const qMonth = Math.floor(d.getMonth() / 3) * 3;
  return new Date(d.getFullYear(), qMonth, 1);
}

function endOfQuarter(d: Date): Date {
  const qMonth = Math.floor(d.getMonth() / 3) * 3;
  return new Date(d.getFullYear(), qMonth + 3, 0);
}

function formatRangeLabel(from: string | undefined, to: string | undefined): string {
  const fmt = (iso?: string) => {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map((n) => parseInt(n, 10));
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };
  if (!from && !to) return "All time";
  if (from && to) return `${fmt(from)} – ${fmt(to)}`;
  if (from) return `Since ${fmt(from)}`;
  return `Through ${fmt(to)}`;
}

function formatItemDate(iso: string): string {
  const [y, m, d] = iso.split("-").map((n) => parseInt(n, 10));
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function weekKey(iso: string): string {
  const [y, m, d] = iso.split("-").map((n) => parseInt(n, 10));
  const dt = new Date(y, m - 1, d);
  return toLocalISO(mondayOf(dt));
}

function weekLabel(weekStartISO: string): string {
  const [y, m, d] = weekStartISO.split("-").map((n) => parseInt(n, 10));
  const start = new Date(y, m - 1, d);
  const end = addDays(start, 6);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const thisMonday = mondayOf(today);
  const lastMonday = addDays(thisMonday, -7);
  const thisMondayISO = toLocalISO(thisMonday);
  const lastMondayISO = toLocalISO(lastMonday);
  const startFmt = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const endFmt = end.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const base = `${startFmt} – ${endFmt}`;
  if (weekStartISO === thisMondayISO) return `${base} · This Week`;
  if (weekStartISO === lastMondayISO) return `${base} · Last Week`;
  return base;
}

// ─── Preset → date range ────────────────────────────────

function rangeForPreset(
  preset: PresetKey,
  customFrom?: string,
  customTo?: string
): { from?: string; to?: string } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  switch (preset) {
    case "this-week": {
      const start = mondayOf(today);
      const end = addDays(start, 6);
      return { from: toLocalISO(start), to: toLocalISO(end) };
    }
    case "last-week": {
      const start = addDays(mondayOf(today), -7);
      const end = addDays(start, 6);
      return { from: toLocalISO(start), to: toLocalISO(end) };
    }
    case "this-month":
      return { from: toLocalISO(startOfMonth(today)), to: toLocalISO(endOfMonth(today)) };
    case "last-30":
      return { from: toLocalISO(addDays(today, -29)), to: toLocalISO(today) };
    case "this-quarter":
      return {
        from: toLocalISO(startOfQuarter(today)),
        to: toLocalISO(endOfQuarter(today)),
      };
    case "all-time":
      return {};
    case "custom":
      return { from: customFrom || undefined, to: customTo || undefined };
  }
}

// ─── Main view ──────────────────────────────────────────

export function ArchiveView() {
  const [preset, setPreset] = useState<PresetKey>("this-week");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [activeSources, setActiveSources] = useState<Set<CompletedSource>>(
    () => new Set(ALL_SOURCES)
  );
  const [collapsedWeeks, setCollapsedWeeks] = useState<Set<string>>(new Set());

  const { from, to } = useMemo(
    () => rangeForPreset(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  // All items in the date range (ignoring source filter) — used for per-source counts
  const itemsInRange = useMemo(
    () => getCompletedItems({ from, to }),
    [from, to]
  );

  // Filtered items (date range + active sources)
  const filtered = useMemo(
    () =>
      itemsInRange.filter((item) =>
        activeSources.size === 0 ? false : activeSources.has(item.source)
      ),
    [itemsInRange, activeSources]
  );

  // Per-source counts within range
  const sourceCounts = useMemo(() => {
    const counts: Record<CompletedSource, number> = {
      big3: 0,
      "quick-fire": 0,
      "sprint-task": 0,
      delegation: 0,
      "key-result": 0,
    };
    for (const item of itemsInRange) counts[item.source]++;
    return counts;
  }, [itemsInRange]);

  // Group filtered items by week
  const grouped = useMemo(() => {
    const map = new Map<string, CompletedItem[]>();
    for (const item of filtered) {
      const key = weekKey(item.completedDate);
      const arr = map.get(key) ?? [];
      arr.push(item);
      map.set(key, arr);
    }
    return Array.from(map.entries())
      .map(([key, items]) => ({ key, items }))
      .sort((a, b) => b.key.localeCompare(a.key));
  }, [filtered]);

  const toggleSource = (s: CompletedSource) => {
    setActiveSources((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  };

  const toggleWeek = (key: string) => {
    setCollapsedWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const rangeLabel = formatRangeLabel(from, to);

  return (
    <div className="p-6 max-w-[1200px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 flex items-center justify-center">
            <ClipboardCheck size={18} className="text-emerald-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-text-primary flex items-center gap-2">
              Completed Tasks
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-bold">
                {filtered.length}
              </span>
            </h1>
            <p className="text-[11px] text-text-muted mt-0.5">{rangeLabel}</p>
          </div>
        </div>
      </div>

      {/* Preset chips */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPreset(p.key)}
            className={cn(
              "px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors border",
              preset === p.key
                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                : "bg-surface-card text-text-muted border-border-default hover:text-text-primary hover:border-border-strong"
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Custom date inputs */}
      {preset === "custom" && (
        <div className="flex flex-wrap items-center gap-3 mb-4 p-3 rounded-xl bg-surface-card border border-border-default">
          <label className="flex items-center gap-2 text-[11px] text-text-muted">
            From
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="bg-surface-elevated border border-border-default rounded-lg px-2 py-1 text-xs text-text-primary focus:outline-none focus:border-border-strong"
            />
          </label>
          <label className="flex items-center gap-2 text-[11px] text-text-muted">
            To
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="bg-surface-elevated border border-border-default rounded-lg px-2 py-1 text-xs text-text-primary focus:outline-none focus:border-border-strong"
            />
          </label>
        </div>
      )}

      {/* Source filter chips */}
      <div className="flex flex-wrap items-center gap-2 mb-6">
        {ALL_SOURCES.map((s) => {
          const meta = SOURCE_META[s];
          const Icon = meta.icon;
          const active = activeSources.has(s);
          return (
            <button
              key={s}
              type="button"
              onClick={() => toggleSource(s)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-all border",
                active
                  ? cn(meta.chip, "ring-1", meta.ring, "border-transparent")
                  : "bg-surface-card text-text-dim border-border-default hover:text-text-muted"
              )}
            >
              <Icon size={11} className={active ? meta.text : undefined} />
              <span>{meta.label}</span>
              <span
                className={cn(
                  "text-[10px] font-mono ml-1",
                  active ? "opacity-90" : "opacity-60"
                )}
              >
                {sourceCounts[s]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Empty state */}
      {filtered.length === 0 && (
        <div className="rounded-xl bg-surface-card border border-border-default p-10 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center mb-3">
            <ClipboardCheck size={22} className="text-emerald-400" />
          </div>
          <p className="text-sm font-medium text-text-primary">No completed tasks match this view</p>
          <p className="text-xs text-text-muted mt-1">
            Try widening the date range or toggling source filters.
          </p>
        </div>
      )}

      {/* Grouped weeks */}
      <div className="space-y-4">
        {grouped.map(({ key, items }) => {
          const collapsed = collapsedWeeks.has(key);
          return (
            <div
              key={key}
              className="rounded-xl bg-surface-card border border-border-default overflow-hidden"
            >
              <button
                type="button"
                onClick={() => toggleWeek(key)}
                className="w-full flex items-center justify-between px-4 py-3 hover:bg-surface-hover transition-colors"
              >
                <div className="flex items-center gap-2">
                  {collapsed ? (
                    <ChevronRight size={14} className="text-text-dim" />
                  ) : (
                    <ChevronDown size={14} className="text-text-dim" />
                  )}
                  <span className="text-xs font-bold uppercase tracking-wider text-text-primary">
                    {weekLabel(key)}
                  </span>
                </div>
                <span className="text-[11px] text-text-muted font-mono">
                  {items.length} {items.length === 1 ? "item" : "items"}
                </span>
              </button>
              {!collapsed && (
                <div className="divide-y divide-border-subtle">
                  {items.map((item) => (
                    <ArchiveRow key={item.id} item={item} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Row ────────────────────────────────────────────────

function ArchiveRow({ item }: { item: CompletedItem }) {
  const meta = SOURCE_META[item.source];
  const Icon = meta.icon;
  return (
    <div className="flex items-start gap-3 px-4 py-3 hover:bg-surface-hover transition-colors">
      <div
        className={cn(
          "w-7 h-7 rounded-lg flex items-center justify-center shrink-0",
          meta.bg
        )}
      >
        <Icon size={13} className={meta.text} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-gray-200">{item.title}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
          <span className="text-[10px] text-text-dim">
            {formatItemDate(item.completedDate)}
          </span>
          <span
            className={cn(
              "text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider",
              meta.chip
            )}
          >
            {meta.label}
          </span>
          {item.category && (
            <span className="text-[10px] text-text-muted">{item.category}</span>
          )}
          {item.assignee && (
            <span className="flex items-center gap-1 text-[10px] text-text-muted">
              {item.initials && (
                <span
                  className="w-4 h-4 rounded-full flex items-center justify-center text-[8px] font-bold text-white"
                  style={{ backgroundColor: item.color || "#666" }}
                >
                  {item.initials}
                </span>
              )}
              {item.assignee}
            </span>
          )}
          {item.metricSummary && (
            <span className="text-[10px] text-emerald-300 font-mono">
              {item.metricSummary}
            </span>
          )}
          {item.linkedKR && (
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400">
              {item.linkedKR}
            </span>
          )}
          {typeof item.daysToClose === "number" && (
            <span className="text-[10px] text-text-dim">
              {item.daysToClose}d to close
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
