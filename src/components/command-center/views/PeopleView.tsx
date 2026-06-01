"use client";

import { useState, type ReactNode } from "react";
import {
  Users,
  Circle,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  Plus,
  Trash2,
} from "lucide-react";
import {
  InlineEdit,
  InlineSelect,
} from "@/components/command-center/blocks/InlineEdit";
import {
  TASK_PRIORITY_BORDERS,
  TEAM,
  INITIAL_SPRINT_TASKS,
  type SprintTask,
} from "@/lib/command-center/data";
import { cn } from "@/lib/command-center/utils";

type TaskStatus = "todo" | "in-progress" | "done" | "blocked";

const STATUS_OPTIONS: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "To Do" },
  { value: "in-progress", label: "In Progress" },
  { value: "blocked", label: "Blocked" },
  { value: "done", label: "Done" },
];

const STATUS_ICONS: Record<TaskStatus, ReactNode> = {
  todo: <Circle size={14} className="text-text-muted" />,
  "in-progress": <Loader2 size={14} className="text-blue-400" />,
  blocked: <AlertTriangle size={14} className="text-amber-400" />,
  done: <CheckCircle2 size={14} className="text-emerald-400" />,
};

const COLUMNS: { key: TaskStatus; label: string }[] = [
  { key: "todo", label: "To Do" },
  { key: "in-progress", label: "In Progress" },
  { key: "blocked", label: "Blocked" },
  { key: "done", label: "Done" },
];

export function PeopleView() {
  const [tasks, setTasks] = useState(INITIAL_SPRINT_TASKS);
  const [view, setView] = useState<"board" | "people">("people");
  const [filterDept, setFilterDept] = useState("all");
  const [selectedPerson, setSelectedPerson] = useState<string | null>(null);
  const [newTaskText, setNewTaskText] = useState("");

  const departments = [...new Set(tasks.map((t) => t.department))];
  const filtered =
    filterDept === "all"
      ? tasks
      : tasks.filter((t) => t.department === filterDept);

  const updateTask = (id: string, updates: Partial<SprintTask>) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...updates } : t))
    );
  };

  const removeTask = (id: string) =>
    setTasks((prev) => prev.filter((t) => t.id !== id));

  const addTask = (assignee: string) => {
    if (!newTaskText.trim()) return;
    const member = TEAM.find((m) => m.name === assignee);
    if (!member) return;
    setTasks((prev) => [
      ...prev,
      {
        id: Date.now().toString(),
        title: newTaskText,
        status: "todo" as TaskStatus,
        priority: "medium" as const,
        dueDate: "TBD",
        department: member.department,
        assignee: member.name,
        initials: member.initials,
        color: member.color,
      },
    ]);
    setNewTaskText("");
  };

  const byPerson = filtered.reduce(
    (acc, task) => {
      if (!acc[task.assignee]) acc[task.assignee] = [];
      acc[task.assignee].push(task);
      return acc;
    },
    {} as Record<string, SprintTask[]>
  );

  return (
    <div className="p-6 max-w-[1200px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/10 flex items-center justify-center">
            <Users size={18} className="text-cyan-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-text-primary">
              People &amp; Projects
            </h1>
            <p className="text-[11px] text-text-muted mt-0.5">
              Who&apos;s doing what — click anything to edit
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setView("people")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors",
              view === "people"
                ? "bg-white/10 text-text-primary"
                : "text-text-muted hover:text-gray-300"
            )}
          >
            By Person
          </button>
          <button
            type="button"
            onClick={() => setView("board")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors",
              view === "board"
                ? "bg-white/10 text-text-primary"
                : "text-text-muted hover:text-gray-300"
            )}
          >
            Board
          </button>
          <div className="w-px h-5 bg-white/10 mx-1" />
          <select
            value={filterDept}
            onChange={(e) => setFilterDept(e.target.value)}
            className="bg-surface-elevated border border-border-default rounded-lg px-3 py-1.5 text-xs text-gray-300 focus:outline-none"
          >
            <option value="all">All Depts</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* By Person view */}
      {view === "people" && (
        <div className="space-y-4">
          {Object.entries(byPerson).map(([person, personTasks]) => {
            const member = TEAM.find((m) => m.name === person);
            const done = personTasks.filter(
              (t) => t.status === "done"
            ).length;
            const blocked = personTasks.filter(
              (t) => t.status === "blocked"
            ).length;
            const total = personTasks.length;
            const pct =
              total > 0 ? Math.round((done / total) * 100) : 0;

            return (
              <div
                key={person}
                className="rounded-xl bg-surface-card border border-border-default hover:border-white/[0.1] transition-all overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-border-default flex items-center gap-3">
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                    style={{
                      backgroundColor: member?.color || "#666",
                    }}
                  >
                    {member?.initials || "?"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-bold text-text-primary">
                      {person}
                    </span>
                    <span className="text-xs text-text-dim ml-2">
                      {member?.role}
                    </span>
                  </div>
                  {blocked > 0 && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-medium">
                      {blocked} blocked
                    </span>
                  )}
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="w-20 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-cyan-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-xs text-text-muted font-mono w-12 text-right">
                      {done}/{total}
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-border-subtle">
                  {personTasks.map((task) => (
                    <div
                      key={task.id}
                      className={cn(
                        "group flex items-center gap-3 px-4 py-2.5 hover:bg-surface-hover transition-colors border-l-2",
                        TASK_PRIORITY_BORDERS[task.priority]
                      )}
                    >
                      <InlineSelect
                        value={task.status}
                        options={STATUS_OPTIONS}
                        onChange={(s) =>
                          updateTask(task.id, { status: s })
                        }
                        renderValue={(v) => STATUS_ICONS[v]}
                      />
                      <InlineEdit
                        value={task.title}
                        onChange={(v) =>
                          updateTask(task.id, { title: v })
                        }
                        className={cn(
                          "text-sm flex-1",
                          task.status === "done"
                            ? "line-through text-text-dim"
                            : "text-gray-300"
                        )}
                      />
                      {task.linkedKR && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 shrink-0 hidden lg:inline">
                          {task.linkedKR}
                        </span>
                      )}
                      <InlineEdit
                        value={task.dueDate}
                        onChange={(v) =>
                          updateTask(task.id, { dueDate: v })
                        }
                        className="text-[10px] text-text-muted shrink-0 w-10 text-center"
                      />
                      <button
                        type="button"
                        onClick={() => removeTask(task.id)}
                        className="opacity-0 group-hover:opacity-100 text-text-ghost hover:text-rose-400 transition-all shrink-0"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="px-4 py-2 border-t border-border-subtle">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={
                        selectedPerson === person ? newTaskText : ""
                      }
                      onFocus={() => setSelectedPerson(person)}
                      onChange={(e) => {
                        setSelectedPerson(person);
                        setNewTaskText(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") addTask(person);
                      }}
                      placeholder={`Add task for ${person}...`}
                      className="flex-1 bg-transparent border-none text-xs text-text-primary placeholder-text-ghost focus:outline-none"
                    />
                    {selectedPerson === person && newTaskText && (
                      <button
                        type="button"
                        onClick={() => addTask(person)}
                        className="text-cyan-400 hover:text-cyan-300 transition-colors"
                      >
                        <Plus size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Board view */}
      {view === "board" && (
        <div className="grid grid-cols-4 gap-3">
          {COLUMNS.map((col) => {
            const colTasks = filtered.filter(
              (t) => t.status === col.key
            );
            return (
              <div key={col.key}>
                <div className="flex items-center gap-2 mb-3 px-1">
                  {STATUS_ICONS[col.key]}
                  <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
                    {col.label}
                  </span>
                  <span className="text-xs text-text-dim ml-auto">
                    {colTasks.length}
                  </span>
                </div>
                <div className="space-y-2">
                  {colTasks.map((task) => (
                    <div
                      key={task.id}
                      className={cn(
                        "group p-3 rounded-xl bg-surface-card border border-border-default hover:border-white/[0.1] transition-all border-l-2",
                        TASK_PRIORITY_BORDERS[task.priority]
                      )}
                    >
                      <InlineEdit
                        value={task.title}
                        onChange={(v) =>
                          updateTask(task.id, { title: v })
                        }
                        className="text-sm text-text-primary font-medium"
                        as="p"
                      />
                      <div className="flex items-center justify-between mt-2">
                        <div className="flex items-center gap-2">
                          <div
                            className="w-5 h-5 rounded-full flex items-center justify-center text-[8px] font-bold text-white"
                            style={{
                              backgroundColor: task.color,
                            }}
                          >
                            {task.initials}
                          </div>
                          <span className="text-[10px] text-text-muted">
                            {task.assignee}
                          </span>
                        </div>
                        <span className="text-[10px] text-text-dim">
                          {task.dueDate}
                        </span>
                      </div>
                      {task.linkedKR && (
                        <span className="inline-block mt-1.5 text-[9px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400">
                          {task.linkedKR}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
