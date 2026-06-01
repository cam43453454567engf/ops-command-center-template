"use client";

import { useState } from "react";
import {
  BarChart3,
  Compass,
  Target,
  TrendingUp,
  TrendingDown,
  Minus,
  ChevronDown,
  ChevronUp,
  Crown,
  AlertTriangle,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  InlineEdit,
  InlineNumber,
  InlineSelect,
} from "@/components/command-center/blocks/InlineEdit";
import {
  STATUS_COLORS,
  DEPT_COLORS,
  PRIORITY_COLORS,
  MAY_OBJECTIVES,
  CEO_PRIORITIES,
  COMPANY_VISION,
  formatValue,
  getProgressPercent,
  type Objective,
  type KeyResult,
  type CEOPriority,
  type StatusKey,
  type PriorityCategory,
} from "@/lib/command-center/data";
import { cn } from "@/lib/command-center/utils";

const STATUS_OPTIONS: { value: StatusKey; label: string; className?: string }[] = [
  { value: "onTrack", label: "On Track", className: "text-emerald-400" },
  { value: "atRisk", label: "At Risk", className: "text-amber-400" },
  { value: "offTrack", label: "Off Track", className: "text-rose-400" },
  { value: "notStarted", label: "Not Started", className: "text-gray-400" },
];

function TrendIcon({ trend }: { trend: "up" | "down" | "flat" }) {
  if (trend === "up") return <TrendingUp size={11} className="text-emerald-400" />;
  if (trend === "down") return <TrendingDown size={11} className="text-rose-400" />;
  return <Minus size={11} className="text-gray-500" />;
}

function StatusDot({ status }: { status: StatusKey }) {
  return (
    <span className={cn("w-2 h-2 rounded-full", STATUS_COLORS[status].dot)} />
  );
}

export function DashboardView() {
  const [vision, setVision] = useState<typeof COMPANY_VISION>(COMPANY_VISION);
  const [objectives, setObjectives] = useState(MAY_OBJECTIVES);
  const [priorities, setPriorities] = useState(CEO_PRIORITIES);
  const [visionExpanded, setVisionExpanded] = useState(false);
  const [expandedPriority, setExpandedPriority] = useState<string | null>(null);

  const updateKR = (objId: string, krId: string, updates: Partial<KeyResult>) => {
    setObjectives((prev) =>
      prev.map((obj) =>
        obj.id === objId
          ? {
              ...obj,
              keyResults: obj.keyResults.map((kr) =>
                kr.id === krId ? { ...kr, ...updates } : kr
              ),
            }
          : obj
      )
    );
  };

  const updatePriority = (id: string, updates: Partial<CEOPriority>) => {
    setPriorities((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...updates } : p))
    );
  };

  const allKRs = objectives.flatMap((o) => o.keyResults);
  const onTrackCount = allKRs.filter((kr) => kr.status === "onTrack").length;
  const atRiskCount = allKRs.filter((kr) => kr.status === "atRisk").length;
  const offTrackCount = allKRs.filter((kr) => kr.status === "offTrack").length;
  const avgProgress =
    allKRs.length > 0
      ? Math.round(
          allKRs.reduce((sum, kr) => sum + getProgressPercent(kr.current, kr.target), 0) /
            allKRs.length
        )
      : 0;

  return (
    <div className="p-6 max-w-[1200px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center">
            <BarChart3 size={18} className="text-blue-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-text-primary">Dashboard</h1>
            <p className="text-[11px] text-text-muted mt-0.5">
              May 2026 — OKRs, Priorities, Strategy
            </p>
          </div>
        </div>
      </div>

      {/* Vision bar */}
      <button
        type="button"
        onClick={() => setVisionExpanded(!visionExpanded)}
        className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-gradient-to-r from-blue-500/[0.04] to-violet-500/[0.04] border border-blue-500/[0.08] hover:border-blue-500/[0.15] transition-all mb-4"
      >
        <div className="flex items-center gap-2">
          <Compass size={14} className="text-blue-400" />
          <span className="text-xs font-semibold text-blue-300">
            Company Vision &amp; North Stars
          </span>
        </div>
        {visionExpanded ? (
          <ChevronUp size={14} className="text-text-muted" />
        ) : (
          <ChevronDown size={14} className="text-text-muted" />
        )}
      </button>

      {visionExpanded && (
        <div className="grid grid-cols-3 gap-3 mb-6">
          {(
            [
              { key: "yearly", label: "This Year", accent: "text-blue-400" },
              { key: "quarterly", label: "This Quarter", accent: "text-violet-400" },
              { key: "monthly", label: "This Month", accent: "text-emerald-400" },
            ] as const
          ).map(({ key, label, accent }) => (
            <div
              key={key}
              className="rounded-xl bg-surface-card border border-border-default p-3"
            >
              <span className={cn("text-[10px] font-bold uppercase tracking-wider", accent)}>
                {label}
              </span>
              <InlineEdit
                value={vision[key]}
                onChange={(v) => setVision((prev) => ({ ...prev, [key]: v }))}
                className="text-xs text-gray-400 mt-1 block"
                multiline
              />
            </div>
          ))}
        </div>
      )}

      {/* Stats row */}
      <div className="grid grid-cols-4 gap-3 mb-6">
        <StatCard
          icon={Target}
          iconColor="text-emerald-400"
          label="On Track"
          value={onTrackCount}
          sub={`of ${allKRs.length} KRs`}
        />
        <StatCard
          icon={AlertTriangle}
          iconColor="text-amber-400"
          label="At Risk"
          value={atRiskCount}
          sub="need attention"
        />
        <StatCard
          icon={Zap}
          iconColor="text-rose-400"
          label="Off Track"
          value={offTrackCount}
          sub="falling behind"
        />
        <StatCard
          icon={BarChart3}
          iconColor="text-blue-400"
          label="Avg Progress"
          value={avgProgress}
          sub="%"
        />
      </div>

      {/* CEO Priorities */}
      <section className="mb-8">
        <div className="flex items-center gap-2 mb-4">
          <Crown size={15} className="text-amber-400" />
          <h2 className="text-sm font-bold text-text-primary uppercase tracking-wider">
            CEO Priorities
          </h2>
          <span className="text-[10px] text-text-dim ml-1">
            — ICE scored, click to expand
          </span>
        </div>

        <div className="space-y-3">
          {(["big-rock", "main", "delegated"] as PriorityCategory[]).map((cat) => {
            const catItems = priorities.filter((p) => p.category === cat);
            if (catItems.length === 0) return null;

            return (
              <div key={cat}>
                <div className="flex items-center gap-2 mb-2">
                  <span
                    className={cn(
                      "text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ring-1",
                      PRIORITY_COLORS[cat].badge
                    )}
                  >
                    {PRIORITY_COLORS[cat].label}
                  </span>
                </div>
                <div className="space-y-1">
                  {catItems.map((p) => (
                    <PriorityRow
                      key={p.id}
                      priority={p}
                      expanded={expandedPriority === p.id}
                      onToggle={() =>
                        setExpandedPriority(expandedPriority === p.id ? null : p.id)
                      }
                      onUpdate={(updates) => updatePriority(p.id, updates)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* OKRs by Department */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Target size={15} className="text-blue-400" />
          <h2 className="text-sm font-bold text-text-primary uppercase tracking-wider">
            OKRs by Department
          </h2>
          <span className="text-[10px] text-text-dim ml-1">
            — May 2026, click any value to edit
          </span>
        </div>

        <div className="space-y-4">
          {objectives.map((obj) => (
            <ObjectiveCard
              key={obj.id}
              objective={obj}
              onUpdateKR={(krId, updates) => updateKR(obj.id, krId, updates)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

function StatCard({
  icon: Icon,
  iconColor,
  label,
  value,
  sub,
}: {
  icon: LucideIcon;
  iconColor: string;
  label: string;
  value: number;
  sub: string;
}) {
  return (
    <div className="p-4 rounded-xl bg-surface-card border border-border-default">
      <div className="flex items-center gap-2 mb-1">
        <Icon size={14} className={iconColor} />
        <span className="text-[10px] text-text-muted uppercase tracking-wider font-medium">
          {label}
        </span>
      </div>
      <div className="flex items-baseline gap-1">
        <span className="text-2xl font-bold text-text-primary">{value}</span>
        <span className="text-xs text-text-muted">{sub}</span>
      </div>
    </div>
  );
}

function PriorityRow({
  priority: p,
  expanded,
  onToggle,
  onUpdate,
}: {
  priority: CEOPriority;
  expanded: boolean;
  onToggle: () => void;
  onUpdate: (updates: Partial<CEOPriority>) => void;
}) {
  const iceScore = p.ice.impact + p.ice.confidence + p.ice.ease;

  return (
    <div
      className={cn(
        "rounded-xl bg-surface-card border border-border-default overflow-hidden transition-all",
        "hover:border-white/[0.1]",
        `border-l-2 ${PRIORITY_COLORS[p.category].border}`
      )}
    >
      <div
        className="flex items-center gap-3 px-4 py-3 cursor-pointer"
        onClick={onToggle}
      >
        <InlineSelect
          value={p.status}
          options={STATUS_OPTIONS}
          onChange={(s) => onUpdate({ status: s })}
          renderValue={(v) => <StatusDot status={v} />}
        />
        <div className="flex-1 min-w-0">
          <InlineEdit
            value={p.title}
            onChange={(v) => onUpdate({ title: v })}
            className="text-sm text-gray-200 font-medium"
          />
        </div>
        <span className="text-[10px] text-text-dim font-mono shrink-0">
          ICE {iceScore}
        </span>
        {expanded ? (
          <ChevronUp size={14} className="text-text-dim" />
        ) : (
          <ChevronDown size={14} className="text-text-dim" />
        )}
      </div>

      {expanded && (
        <div className="px-4 pb-3 pt-1 border-t border-border-subtle space-y-2">
          <div className="grid grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-text-dim uppercase text-[9px] tracking-wider">Who</span>
              <InlineEdit
                value={p.who}
                onChange={(v) => onUpdate({ who: v })}
                className="text-gray-300 block mt-0.5"
              />
            </div>
            <div>
              <span className="text-text-dim uppercase text-[9px] tracking-wider">What</span>
              <InlineEdit
                value={p.what}
                onChange={(v) => onUpdate({ what: v })}
                className="text-gray-300 block mt-0.5"
              />
            </div>
            <div>
              <span className="text-text-dim uppercase text-[9px] tracking-wider">Why</span>
              <InlineEdit
                value={p.why}
                onChange={(v) => onUpdate({ why: v })}
                className="text-gray-300 block mt-0.5"
              />
            </div>
          </div>
          <div className="flex gap-4">
            {(["impact", "confidence", "ease"] as const).map((dim) => (
              <div key={dim} className="flex items-center gap-1.5">
                <span className="text-[9px] text-text-dim uppercase tracking-wider">
                  {dim[0].toUpperCase()}
                </span>
                <InlineNumber
                  value={p.ice[dim]}
                  onChange={(v) =>
                    onUpdate({ ice: { ...p.ice, [dim]: v } })
                  }
                  className="text-xs text-text-primary font-bold"
                  min={1}
                  max={10}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ObjectiveCard({
  objective: obj,
  onUpdateKR,
}: {
  objective: Objective;
  onUpdateKR: (krId: string, updates: Partial<KeyResult>) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const dept = DEPT_COLORS[obj.department as keyof typeof DEPT_COLORS];
  const avgPct =
    obj.keyResults.length > 0
      ? Math.round(
          obj.keyResults.reduce(
            (sum, kr) => sum + getProgressPercent(kr.current, kr.target),
            0
          ) / obj.keyResults.length
        )
      : 0;

  return (
    <div className="rounded-xl bg-surface-card border border-border-default overflow-hidden">
      <div
        className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-surface-hover transition-colors"
        onClick={() => setExpanded(!expanded)}
      >
        <span className="text-[10px] font-bold text-text-muted w-6">{obj.departmentIcon}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider",
                dept?.bg,
                dept?.text
              )}
            >
              {obj.department}
            </span>
            <span className="text-sm font-bold text-text-primary truncate">
              {obj.title}
            </span>
          </div>
          <p className="text-[10px] text-text-dim mt-0.5 truncate">
            Constraint: {obj.biggestConstraint}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-16 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-500"
                style={{ width: `${avgPct}%` }}
              />
            </div>
            <span className="text-xs text-text-muted font-mono">{avgPct}%</span>
          </div>
          {expanded ? (
            <ChevronUp size={14} className="text-text-dim" />
          ) : (
            <ChevronDown size={14} className="text-text-dim" />
          )}
        </div>
      </div>

      {expanded && (
        <div className="divide-y divide-border-subtle">
          {obj.keyResults.map((kr) => (
            <KRRow
              key={kr.id}
              kr={kr}
              onUpdate={(updates) => onUpdateKR(kr.id, updates)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function KRRow({
  kr,
  onUpdate,
}: {
  kr: KeyResult;
  onUpdate: (updates: Partial<KeyResult>) => void;
}) {
  const pct = getProgressPercent(kr.current, kr.target);
  const colors = STATUS_COLORS[kr.status];

  return (
    <div className="group flex items-center gap-3 px-4 py-2.5 hover:bg-surface-hover transition-colors">
      <InlineSelect
        value={kr.status}
        options={STATUS_OPTIONS}
        onChange={(s) => onUpdate({ status: s })}
        renderValue={(v) => <StatusDot status={v} />}
      />
      <div className="flex-1 min-w-0">
        <InlineEdit
          value={kr.title}
          onChange={(v) => onUpdate({ title: v })}
          className="text-sm text-gray-300"
        />
      </div>
      <div className="flex items-center gap-1">
        <InlineNumber
          value={kr.current}
          onChange={(v) => onUpdate({ current: v })}
          className="text-xs text-text-primary font-semibold"
          prefix={kr.unit === "$" ? "$" : ""}
          suffix={kr.unit === "%" ? "%" : ""}
        />
        <span className="text-[10px] text-text-dim">/</span>
        <span className="text-[10px] text-text-dim">
          {formatValue(kr.target, kr.unit)}
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <div className="w-16 h-1 rounded-full bg-white/[0.06] overflow-hidden">
          <div
            className={cn("h-full rounded-full transition-all duration-500", colors.bar)}
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="text-[10px] text-text-dim font-mono w-8 text-right">
          {pct}%
        </span>
      </div>
      <TrendIcon trend={kr.trend} />
      <div
        className="w-5 h-5 rounded-full bg-white/[0.06] flex items-center justify-center text-[8px] font-bold text-text-primary shrink-0"
        title={kr.owner}
      >
        {kr.ownerAvatar}
      </div>
    </div>
  );
}
