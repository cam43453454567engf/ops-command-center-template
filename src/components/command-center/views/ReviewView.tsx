"use client";

import { useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Target,
  Trophy,
  BarChart3,
  Users,
  Bold,
  Italic,
  List,
  ListChecks,
  Undo2,
  Redo2,
} from "lucide-react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Placeholder from "@tiptap/extension-placeholder";
import {
  COMPLETED_TASKS,
  DELEGATIONS_CLOSED,
  DELEGATIONS_OPEN,
  WEEK_STATS,
} from "@/lib/command-center/data";
import { cn } from "@/lib/command-center/utils";

export function ReviewView() {
  const [weekOffset, setWeekOffset] = useState(0);

  const getWeekRange = (offset: number) => {
    const now = new Date();
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay() + 1 + offset * 7);
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 4);
    return {
      start: startOfWeek.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      end: endOfWeek.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    };
  };

  const week = getWeekRange(weekOffset);
  const isCurrentWeek = weekOffset === 0;

  const reflectionEditor = useEditor({
    extensions: [
      StarterKit,
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        placeholder: "Write your weekly reflection here... What went well? What didn't? What will you change next week?",
      }),
    ],
    content: `<h3>Wins</h3><ul><li><p>Locked in tiered pricing model, should help conversion</p></li><li><p>3 new ad creatives recorded in one session</p></li><li><p>Closer 1-on-1 went well, new cash per call target set</p></li></ul><h3>What Didn't Work</h3><ul><li><p>Delegation follow-through still weak, 4 items still open</p></li><li><p>Missed one of the weekly personal targets</p></li></ul><h3>Lessons &amp; Adjustments</h3><ul><li><p>Need clearer deadlines on delegations. "ASAP" doesn't work</p></li><li><p>Block 30min at end of day for delegation check-ins</p></li></ul><h3>Focus for Next Week</h3><ul><li><p>Push the in-person event to full execution</p></li><li><p>Close out all open delegations, schedule 1-on-1s</p></li><li><p>Hold the line on the weekly non-negotiables</p></li></ul>`,
    editorProps: {
      attributes: {
        class: "tiptap-editor focus:outline-none min-h-[300px] px-5 py-4",
      },
    },
    immediatelyRender: false,
  });

  const completionPct = Math.round((WEEK_STATS.tasksCompleted / WEEK_STATS.tasksPlanned) * 100);

  return (
    <div className="p-8 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-violet-500/10 flex items-center justify-center">
            <BookOpen size={20} className="text-violet-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-text-primary flex items-center gap-2">
              Weekly Review
              {isCurrentWeek && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-400 font-medium">
                  THIS WEEK
                </span>
              )}
            </h1>
            <p className="text-sm text-text-muted mt-0.5">
              Reflect on what you built, what slipped, and what&apos;s next
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setWeekOffset((w) => w - 1)} className="p-2 rounded-lg hover:bg-white/5 text-text-muted">
            <ChevronLeft size={18} />
          </button>
          <div className="px-4 py-2 rounded-lg bg-surface-elevated border border-border-strong text-sm font-medium text-text-primary min-w-[220px] text-center">
            {week.start} – {week.end}
          </div>
          <button
            type="button"
            onClick={() => setWeekOffset((w) => Math.min(w + 1, 0))}
            className={cn("p-2 rounded-lg hover:bg-white/5", weekOffset >= 0 ? "text-text-ghost" : "text-text-muted")}
            disabled={weekOffset >= 0}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="p-4 rounded-xl bg-surface-card border border-border-default">
          <div className="flex items-center gap-2 mb-1">
            <CheckCircle2 size={14} className="text-emerald-400" />
            <span className="text-[10px] text-text-muted uppercase tracking-wider">Completed</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-text-primary">{WEEK_STATS.tasksCompleted}</span>
            <span className="text-sm text-text-muted">/ {WEEK_STATS.tasksPlanned} planned</span>
          </div>
          <div className="mt-2 w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${completionPct}%` }} />
          </div>
          <span className="text-xs text-emerald-400 mt-1">{completionPct}% hit rate</span>
        </div>

        <div className="p-4 rounded-xl bg-surface-card border border-border-default">
          <div className="flex items-center gap-2 mb-1">
            <Users size={14} className="text-blue-400" />
            <span className="text-[10px] text-text-muted uppercase tracking-wider">Delegations</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-text-primary">{WEEK_STATS.delegationsClosed}</span>
            <span className="text-sm text-text-muted">/ {WEEK_STATS.delegationsSent} closed</span>
          </div>
          <span className="text-xs text-amber-400 mt-2 block">{DELEGATIONS_OPEN.length} still open →</span>
        </div>

        <div className="p-4 rounded-xl bg-surface-card border border-border-default">
          <div className="flex items-center gap-2 mb-1">
            <Target size={14} className="text-rose-400" />
            <span className="text-[10px] text-text-muted uppercase tracking-wider">Non-Negotiables</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-text-primary">{WEEK_STATS.nonNegotiableHitRate}%</span>
            <span className="text-sm text-text-muted">hit rate</span>
          </div>
          <span className="text-xs text-text-muted mt-2 block">4 of 5 days completed</span>
        </div>

        <div className="p-4 rounded-xl bg-surface-card border border-border-default">
          <div className="flex items-center gap-2 mb-1">
            <BarChart3 size={14} className="text-purple-400" />
            <span className="text-[10px] text-text-muted uppercase tracking-wider">Avg/Day</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-text-primary">{WEEK_STATS.avgTasksPerDay}</span>
            <span className="text-sm text-text-muted">tasks/day</span>
          </div>
          <span className="text-xs text-text-muted mt-2 block">Across 5 workdays</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        {/* Left — Reflection Editor */}
        <div className="lg:col-span-3">
          <div className="rounded-xl bg-surface-card border border-border-default overflow-hidden">
            <div className="px-5 py-3 border-b border-border-default flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen size={14} className="text-violet-400" />
                <span className="text-sm font-bold text-text-primary uppercase tracking-wider">Reflection</span>
              </div>
              {reflectionEditor && (
                <div className="flex items-center gap-1">
                  {[
                    { icon: Bold, cmd: () => reflectionEditor.chain().focus().toggleBold().run(), active: reflectionEditor.isActive("bold") },
                    { icon: Italic, cmd: () => reflectionEditor.chain().focus().toggleItalic().run(), active: reflectionEditor.isActive("italic") },
                    { icon: List, cmd: () => reflectionEditor.chain().focus().toggleBulletList().run(), active: reflectionEditor.isActive("bulletList") },
                    { icon: ListChecks, cmd: () => reflectionEditor.chain().focus().toggleTaskList().run(), active: reflectionEditor.isActive("taskList") },
                    null,
                    { icon: Undo2, cmd: () => reflectionEditor.chain().focus().undo().run(), active: false },
                    { icon: Redo2, cmd: () => reflectionEditor.chain().focus().redo().run(), active: false },
                  ].map((item, i) =>
                    item === null ? (
                      <div key={`sep-${i}`} className="w-px h-4 bg-white/10 mx-1" />
                    ) : (
                      <button
                        key={i}
                        type="button"
                        onClick={item.cmd}
                        className={cn(
                          "p-1.5 rounded-md transition-colors",
                          item.active ? "bg-white/10 text-text-primary" : "text-text-muted hover:text-gray-300"
                        )}
                      >
                        <item.icon size={14} />
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
            <EditorContent editor={reflectionEditor} />
          </div>
        </div>

        {/* Right — What Got Done + Open Items */}
        <div className="lg:col-span-2 space-y-6">
          {/* Completed */}
          <div className="rounded-xl bg-surface-card border border-border-default overflow-hidden">
            <div className="px-4 py-3 border-b border-border-default flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trophy size={14} className="text-emerald-400" />
                <span className="text-sm font-bold text-text-primary uppercase tracking-wider">Completed</span>
              </div>
              <span className="text-xs text-text-muted">{COMPLETED_TASKS.length} tasks</span>
            </div>
            <div className="p-3 space-y-1 max-h-[280px] overflow-y-auto">
              {COMPLETED_TASKS.map((task) => (
                <div key={task.id} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-surface-hover transition-colors">
                  <CheckCircle2 size={14} className="text-emerald-400 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-300 truncate">{task.text}</p>
                    <p className="text-[10px] text-text-dim">{task.completedDate} · {task.category}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Delegations closed */}
          <div className="rounded-xl bg-surface-card border border-border-default overflow-hidden">
            <div className="px-4 py-3 border-b border-border-default flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={14} className="text-blue-400" />
                <span className="text-sm font-bold text-text-primary uppercase tracking-wider">Delegations Closed</span>
              </div>
              <span className="text-xs text-text-muted">{DELEGATIONS_CLOSED.length}</span>
            </div>
            <div className="p-3 space-y-1">
              {DELEGATIONS_CLOSED.map((d) => (
                <div key={d.id} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-surface-hover">
                  <CheckCircle2 size={14} className="text-blue-400 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-300 truncate">{d.text}</p>
                    <p className="text-[10px] text-text-dim">→ {d.assignee} · {d.daysOpen}d to close</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Carried Forward */}
          <div className="rounded-xl bg-surface-card border border-amber-500/[0.12] overflow-hidden">
            <div className="px-4 py-3 border-b border-border-default flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle size={14} className="text-amber-400" />
                <span className="text-sm font-bold text-text-primary uppercase tracking-wider">Carried Forward</span>
              </div>
              <span className="text-xs text-amber-400">{DELEGATIONS_OPEN.length} open</span>
            </div>
            <div className="p-3 space-y-1">
              {DELEGATIONS_OPEN.map((d) => (
                <div key={d.id} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-surface-hover">
                  <Clock size={14} className={cn("flex-shrink-0", d.status === "overdue" ? "text-rose-400" : "text-amber-400")} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-300 truncate">{d.text}</p>
                    <p className="text-[10px] text-text-dim">→ {d.assignee} · {d.daysOpen}d open</p>
                  </div>
                  <span className={cn(
                    "text-[10px] px-1.5 py-0.5 rounded-full font-medium",
                    d.status === "overdue" ? "bg-rose-500/10 text-rose-400" : "bg-amber-500/10 text-amber-400"
                  )}>
                    {d.status === "overdue" ? "OVERDUE" : "IN PROGRESS"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
