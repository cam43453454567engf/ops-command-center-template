"use client";

import { useState, type ReactNode } from "react";
import {
  Sun,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Circle,
  Plus,
  Trash2,
  Send,
  Clock,
  AlertCircle,
  Compass,
  Target,
  Star,
  Heart,
  DollarSign,
  Dumbbell,
  Flame,
} from "lucide-react";
import { MiniEditor } from "@/components/command-center/blocks/MiniEditor";
import { cn } from "@/lib/command-center/utils";
import type { Task } from "@/lib/command-center/data";

interface DelegatedItem {
  id: string;
  text: string;
  assignee: string;
  dueDate: string;
  status: "pending" | "sent";
}

function TaskSection({
  title,
  icon,
  accent,
  description,
  tasks,
  onToggle,
  onRemove,
  onAdd,
  onEdit,
  showExpand,
}: {
  title: string;
  icon: ReactNode;
  accent: string;
  description?: string;
  tasks: Task[];
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  onAdd: (text: string) => void;
  onEdit: (id: string, text: string) => void;
  showExpand?: boolean;
}) {
  const [newText, setNewText] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const done = tasks.filter((t) => t.done).length;

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-300">
            {title}
          </h3>
          {description && (
            <span className="text-[10px] text-text-dim">{description}</span>
          )}
        </div>
        <span className={cn("text-xs font-mono", accent)}>
          {done}/{tasks.length}
        </span>
      </div>

      <div className="space-y-1">
        {tasks.map((task) => (
          <div key={task.id} className="group">
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-surface-hover hover:bg-surface-elevated border border-border-subtle hover:border-border-strong transition-all">
              <button
                type="button"
                onClick={() => onToggle(task.id)}
                className="shrink-0"
              >
                {task.done ? (
                  <CheckCircle2 size={16} className="text-emerald-400" />
                ) : (
                  <Circle
                    size={16}
                    className="text-text-dim hover:text-text-muted"
                  />
                )}
              </button>
              <input
                type="text"
                value={task.text}
                onChange={(e) => onEdit(task.id, e.target.value)}
                className={cn(
                  "flex-1 bg-transparent border-none focus:outline-none text-sm",
                  task.done ? "line-through text-text-dim" : "text-gray-300"
                )}
              />
              {showExpand && !task.done && (
                <button
                  type="button"
                  onClick={() =>
                    setExpandedId(expandedId === task.id ? null : task.id)
                  }
                  className="text-text-ghost hover:text-text-muted transition-colors shrink-0"
                >
                  {expandedId === task.id ? (
                    <ChevronDown size={12} />
                  ) : (
                    <ChevronRight size={12} />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => onRemove(task.id)}
                className="opacity-0 group-hover:opacity-100 text-text-ghost hover:text-rose-400 transition-all shrink-0"
              >
                <Trash2 size={12} />
              </button>
            </div>
            {showExpand && expandedId === task.id && (
              <div className="ml-8 mt-1 mb-2 p-3 rounded-lg bg-surface-hover border border-border-default">
                <MiniEditor
                  content={task.richContent || `<p>${task.text}</p>`}
                  placeholder="Add details, sub-bullets, links..."
                  minHeight="min-h-[60px]"
                />
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex gap-2 mt-2">
        <input
          type="text"
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && newText.trim()) {
              onAdd(newText);
              setNewText("");
            }
          }}
          placeholder={`Add ${title.toLowerCase()}...`}
          className="flex-1 bg-surface-hover border border-border-subtle rounded-lg px-3 py-1.5 text-xs text-text-primary placeholder-text-dim focus:outline-none focus:border-border-strong"
        />
        <button
          type="button"
          onClick={() => {
            if (newText.trim()) {
              onAdd(newText);
              setNewText("");
            }
          }}
          className={cn(
            "px-2 py-1.5 rounded-lg text-xs transition-colors hover:opacity-80",
            accent.replace("text-", "bg-").replace("400", "500/10"),
            accent
          )}
        >
          <Plus size={14} />
        </button>
      </div>
    </div>
  );
}

export function MyDayView() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [contextExpanded, setContextExpanded] = useState(false);

  const isToday = currentDate.toDateString() === new Date().toDateString();
  const formatDate = (d: Date) =>
    d.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
  const prevDay = () =>
    setCurrentDate((d) => new Date(d.getTime() - 86400000));
  const nextDay = () =>
    setCurrentDate((d) => new Date(d.getTime() + 86400000));

  const [big3, setBig3] = useState<Task[]>([
    { id: "b1", text: "Record 3 new ad creatives — multiple angles", done: false },
    { id: "b2", text: "Roll out tiered pricing model", done: false },
    { id: "b3", text: "1-on-1 with Casey — fix cash per call", done: false },
  ]);

  const [quickFires, setQuickFires] = useState<Task[]>([
    {
      id: "q1",
      text: "Finish onboarding deck and implement into flow",
      done: false,
      richContent:
        "<p>Finish onboarding deck</p><ul><li><p>Get final slides reviewed by Wed</p></li><li><p>Add <strong>ROI calculator</strong> slide</p></li></ul>",
    },
    { id: "q2", text: "Plan this month's guest speaker", done: false },
    { id: "q3", text: "1-on-1 with two reps on scaling AI offer", done: false },
    { id: "q4", text: "Update main website with new GHL calendar links", done: false },
    { id: "q5", text: "Put finance snapshots into dashboards", done: false },
    { id: "q6", text: "SMS reminder sequence implementation review", done: false },
  ]);

  const [waitingOn, setWaitingOn] = useState<Task[]>([
    { id: "w1", text: "Expense audit results — Skylar", done: false },
    { id: "w2", text: "Corporate card approval — Skylar", done: false },
    { id: "w3", text: "attribution accuracy report — Kai", done: false },
    { id: "w4", text: "Done-with-you course progress update — Devon Ellis", done: false },
  ]);

  const [delegations, setDelegations] = useState<DelegatedItem[]>([]);
  const [showDelegateForm, setShowDelegateForm] = useState(false);
  const [newDel, setNewDel] = useState("");
  const [delAssignee, setDelAssignee] = useState("");
  const teamMembers = [
    "Skylar",
    "Nina",
    "Devon Ellis",
    "Harlow",
    "Casey",
    "Theo",
    "Eli",
    "Kai",
    "Avery",
  ];

  const makeOps = (
    setter: React.Dispatch<React.SetStateAction<Task[]>>
  ) => ({
    toggle: (id: string) =>
      setter((prev) =>
        prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
      ),
    remove: (id: string) =>
      setter((prev) => prev.filter((t) => t.id !== id)),
    add: (text: string) =>
      setter((prev) => [
        ...prev,
        { id: Date.now().toString(), text, done: false },
      ]),
    edit: (id: string, text: string) =>
      setter((prev) =>
        prev.map((t) => (t.id === id ? { ...t, text } : t))
      ),
  });

  const big3Ops = makeOps(setBig3);
  const qfOps = makeOps(setQuickFires);
  const woOps = makeOps(setWaitingOn);

  const totalDone =
    big3.filter((t) => t.done).length +
    quickFires.filter((t) => t.done).length;
  const totalActive = big3.length + quickFires.length;
  const pct =
    totalActive > 0 ? Math.round((totalDone / totalActive) * 100) : 0;

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/10 flex items-center justify-center">
            <Sun size={18} className="text-amber-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-text-primary flex items-center gap-2">
              My Day
              {isToday && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold">
                  TODAY
                </span>
              )}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={prevDay}
            className="p-1.5 rounded-lg hover:bg-white/5 text-text-muted"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="px-3 py-1.5 rounded-lg bg-surface-elevated border border-border-default text-xs font-medium text-text-primary min-w-[180px] text-center">
            {formatDate(currentDate)}
          </div>
          <button
            type="button"
            onClick={nextDay}
            className="p-1.5 rounded-lg hover:bg-white/5 text-text-muted"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Progress */}
      <div className="mb-6 flex items-center gap-4">
        <div className="flex-1 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="text-xs font-mono text-text-muted">{pct}%</span>
      </div>

      {/* North Stars */}
      <button
        type="button"
        onClick={() => setContextExpanded(!contextExpanded)}
        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-gradient-to-r from-purple-500/[0.04] to-amber-500/[0.04] border border-purple-500/[0.08] hover:border-purple-500/[0.15] transition-all mb-6"
      >
        <div className="flex items-center gap-2">
          <Compass size={13} className="text-purple-400" />
          <span className="text-xs font-medium text-purple-300">
            North Stars &amp; Personal Targets
          </span>
        </div>
        {contextExpanded ? (
          <ChevronUp size={14} className="text-text-muted" />
        ) : (
          <ChevronDown size={14} className="text-text-muted" />
        )}
      </button>

      {contextExpanded && (
        <div className="mb-6 grid grid-cols-3 gap-3">
          <div className="rounded-xl bg-surface-card border border-border-default p-3">
            <div className="flex items-center gap-1.5 mb-2">
              <Star size={11} className="text-amber-400" />
              <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                Core Business
              </span>
            </div>
            <ul className="space-y-1.5">
              <li className="text-[11px] text-text-tertiary flex items-start gap-1.5">
                <span className="w-1 h-1 rounded-full bg-amber-400/50 mt-1.5 shrink-0" />
                Get ads back at 3x+ ROAS
              </li>
              <li className="text-[11px] text-text-tertiary flex items-start gap-1.5">
                <span className="w-1 h-1 rounded-full bg-amber-400/50 mt-1.5 shrink-0" />
                Consistently 40%+ margins
              </li>
              <li className="text-[11px] text-text-tertiary flex items-start gap-1.5">
                <span className="w-1 h-1 rounded-full bg-amber-400/50 mt-1.5 shrink-0" />
                Prep to exit by start of 2027
              </li>
            </ul>
          </div>
          <div className="rounded-xl bg-surface-card border border-border-default p-3">
            <div className="flex items-center gap-1.5 mb-2">
              <Star size={11} className="text-blue-400" />
              <span className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">
                Pro Plan
              </span>
            </div>
            <ul className="space-y-1.5">
              <li className="text-[11px] text-text-tertiary flex items-start gap-1.5">
                <span className="w-1 h-1 rounded-full bg-blue-400/50 mt-1.5 shrink-0" />
                Consistent 3x ROAS + scale organically
              </li>
              <li className="text-[11px] text-text-tertiary flex items-start gap-1.5">
                <span className="w-1 h-1 rounded-full bg-blue-400/50 mt-1.5 shrink-0" />
                Hit $1M/mo
              </li>
            </ul>
          </div>
          <div className="rounded-xl bg-surface-card border border-border-default p-3">
            <div className="flex items-center gap-1.5 mb-2">
              <Target size={11} className="text-emerald-400" />
              <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
                Personal
              </span>
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] text-text-tertiary flex items-start gap-1.5">
                <Dumbbell size={10} className="text-rose-400 mt-0.5 shrink-0" />
                4x weights, 2x cardio
              </div>
              <div className="text-[11px] text-text-tertiary flex items-start gap-1.5">
                <DollarSign size={10} className="text-green-400 mt-0.5 shrink-0" />
                $1M/mo this month
              </div>
              <div className="text-[11px] text-text-tertiary flex items-start gap-1.5">
                <Heart size={10} className="text-pink-400 mt-0.5 shrink-0" />
                2x dates + cold approach every opp
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Left — Tasks */}
        <div className="lg:col-span-3">
          <TaskSection
            title="Big 3"
            icon={<AlertCircle size={13} className="text-rose-400" />}
            accent="text-rose-400"
            description="— Today's non-negotiable outcomes"
            tasks={big3}
            onToggle={big3Ops.toggle}
            onRemove={big3Ops.remove}
            onAdd={big3Ops.add}
            onEdit={big3Ops.edit}
          />

          <TaskSection
            title="Quick Fires"
            icon={<Flame size={13} className="text-orange-400" />}
            accent="text-orange-400"
            description="— Click to expand and edit details"
            tasks={quickFires}
            onToggle={qfOps.toggle}
            onRemove={qfOps.remove}
            onAdd={qfOps.add}
            onEdit={qfOps.edit}
            showExpand
          />

          <TaskSection
            title="Waiting On"
            icon={<Clock size={13} className="text-amber-400" />}
            accent="text-amber-400"
            description="— Delegated, awaiting response"
            tasks={waitingOn}
            onToggle={woOps.toggle}
            onRemove={woOps.remove}
            onAdd={woOps.add}
            onEdit={woOps.edit}
          />
        </div>

        {/* Right — Notes + Delegate */}
        <div className="lg:col-span-2 space-y-4">
          <div className="rounded-xl bg-surface-card border border-border-default overflow-hidden">
            <div className="px-3 py-2 border-b border-border-default flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Send size={12} className="text-violet-400" />
                <span className="text-xs font-bold text-gray-300 uppercase tracking-wider">
                  Quick Delegate
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowDelegateForm(!showDelegateForm)}
                className="p-1 rounded hover:bg-white/5 text-text-muted"
              >
                <Plus size={14} />
              </button>
            </div>
            {showDelegateForm && (
              <div className="p-3 border-b border-border-default space-y-2">
                <input
                  type="text"
                  value={newDel}
                  onChange={(e) => setNewDel(e.target.value)}
                  placeholder="What needs to be done?"
                  className="w-full bg-surface-elevated border border-border-default rounded-lg px-3 py-1.5 text-xs text-text-primary placeholder-text-dim focus:outline-none"
                />
                <div className="flex gap-2">
                  <select
                    value={delAssignee}
                    onChange={(e) => setDelAssignee(e.target.value)}
                    className="flex-1 bg-surface-elevated border border-border-default rounded-lg px-3 py-1.5 text-xs text-text-primary focus:outline-none"
                  >
                    <option value="">Assign to...</option>
                    {teamMembers.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (newDel.trim() && delAssignee) {
                        setDelegations((prev) => [
                          ...prev,
                          {
                            id: Date.now().toString(),
                            text: newDel,
                            assignee: delAssignee,
                            dueDate: "This week",
                            status: "sent",
                          },
                        ]);
                        setNewDel("");
                        setDelAssignee("");
                        setShowDelegateForm(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-violet-500/20 text-violet-400 text-xs font-medium hover:bg-violet-500/30 transition-colors"
                  >
                    Send
                  </button>
                </div>
              </div>
            )}
            <div className="p-3 space-y-1.5">
              {delegations.length === 0 && (
                <p className="text-[10px] text-text-dim text-center py-1">
                  Hit + to delegate a task
                </p>
              )}
              {delegations.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center gap-2 p-2 rounded-lg bg-surface-hover border border-border-subtle"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-300 truncate">{d.text}</p>
                    <p className="text-[10px] text-text-dim">
                      → {d.assignee}
                    </p>
                  </div>
                  <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400">
                    SENT
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Notes */}
          <div className="rounded-xl bg-surface-card border border-border-default overflow-hidden">
            <div className="px-3 py-2 border-b border-border-default">
              <span className="text-xs font-bold text-gray-300 uppercase tracking-wider">
                Notes &amp; Links
              </span>
            </div>
            <div className="p-3">
              <MiniEditor
                content="<p>Quick brain dump: links, ideas, anything for today.</p><ul><li><p>Check ad performance on $600/day spend</p></li><li><p>Review OKR tool comparison notes</p></li></ul>"
                placeholder="Start typing..."
                minHeight="min-h-[120px]"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
