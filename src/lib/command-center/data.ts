/**
 * Ops Command Center — Mock Data + Design Tokens
 *
 * All data is currently static/mock. When Supabase is connected,
 * these types stay the same — only the data source changes.
 */

// ─── Surface Colors ─────────────────────────────────────

export const SURFACE = {
  base: "var(--surface-base)",
  sidebar: "var(--surface-sidebar)",
  card: "var(--surface-card)",
  hover: "var(--surface-hover)",
  active: "var(--surface-active)",
  elevated: "var(--surface-elevated)",
} as const;

// ─── Status Colors ──────────────────────────────────────

export const STATUS_COLORS = {
  onTrack: {
    text: "text-emerald-400",
    bg: "bg-emerald-500/15",
    ring: "ring-emerald-500/30",
    bar: "bg-emerald-500",
    dot: "bg-emerald-400",
    hex: "#34d399",
  },
  atRisk: {
    text: "text-amber-400",
    bg: "bg-amber-500/15",
    ring: "ring-amber-500/30",
    bar: "bg-amber-500",
    dot: "bg-amber-400",
    hex: "#fbbf24",
  },
  offTrack: {
    text: "text-rose-400",
    bg: "bg-rose-500/15",
    ring: "ring-rose-500/30",
    bar: "bg-rose-500",
    dot: "bg-rose-400",
    hex: "#f87171",
  },
  notStarted: {
    text: "text-gray-400",
    bg: "bg-gray-500/15",
    ring: "ring-gray-500/30",
    bar: "bg-gray-600",
    dot: "bg-gray-400",
    hex: "#9ca3af",
  },
} as const;

export type StatusKey = keyof typeof STATUS_COLORS;

export const STATUS_LABELS: Record<StatusKey, string> = {
  onTrack: "On Track",
  atRisk: "At Risk",
  offTrack: "Off Track",
  notStarted: "Not Started",
};

// ─── Department Colors ──────────────────────────────────

export const DEPT_COLORS = {
  "Marketing & Sales": {
    text: "text-blue-400",
    bg: "bg-blue-500/20",
    icon: "bg-blue-500/20",
    hex: "#60a5fa",
  },
  "Ops & Team": {
    text: "text-emerald-400",
    bg: "bg-emerald-500/20",
    icon: "bg-emerald-500/20",
    hex: "#34d399",
  },
  "Client Success": {
    text: "text-violet-400",
    bg: "bg-violet-500/20",
    icon: "bg-violet-500/20",
    hex: "#a78bfa",
  },
  Product: {
    text: "text-amber-400",
    bg: "bg-amber-500/20",
    icon: "bg-amber-500/20",
    hex: "#fbbf24",
  },
} as const;

// ─── Priority Colors ────────────────────────────────────

export const PRIORITY_COLORS = {
  "big-rock": {
    badge: "bg-amber-500/20 text-amber-300 ring-amber-500/30",
    border: "border-l-amber-500",
    label: "Big Rock",
  },
  main: {
    badge: "bg-blue-500/20 text-blue-300 ring-blue-500/30",
    border: "border-l-blue-500",
    label: "Priority",
  },
  delegated: {
    badge: "bg-violet-500/20 text-violet-300 ring-violet-500/30",
    border: "border-l-violet-500",
    label: "Delegated",
  },
} as const;

export type PriorityCategory = keyof typeof PRIORITY_COLORS;

// ─── Task Priority Colors ───────────────────────────────

export const TASK_PRIORITY_BORDERS = {
  urgent: "border-l-rose-500",
  high: "border-l-amber-500",
  medium: "border-l-blue-500",
  low: "border-l-gray-600",
} as const;

export type TaskPriority = keyof typeof TASK_PRIORITY_BORDERS;

// ─── Core Types ─────────────────────────────────────────

export interface KeyResult {
  id: string;
  title: string;
  owner: string;
  ownerAvatar: string;
  current: number;
  target: number;
  unit: "$" | "%" | "";
  status: StatusKey;
  trend: "up" | "down" | "flat";
  lastUpdated: string;
  notes?: string;
}

export interface Objective {
  id: string;
  title: string;
  department: string;
  departmentIcon: string;
  biggestConstraint: string;
  keyResults: KeyResult[];
}

export interface CEOPriority {
  id: string;
  title: string;
  category: PriorityCategory;
  ice: { impact: number; confidence: number; ease: number };
  who: string;
  what: string;
  why: string;
  status: StatusKey;
}

export interface Task {
  id: string;
  text: string;
  done: boolean;
  richContent?: string;
}

export interface SprintTask {
  id: string;
  title: string;
  status: "todo" | "in-progress" | "done" | "blocked";
  priority: TaskPriority;
  dueDate: string;
  department: string;
  assignee: string;
  initials: string;
  color: string;
  linkedKR?: string;
}

export interface TeamMember {
  id: string;
  name: string;
  initials: string;
  role: string;
  department: string;
  color: string;
}

export interface CompletedTask {
  id: string;
  text: string;
  completedDate: string;
  category: string;
}

export interface DelegationClosed {
  id: string;
  text: string;
  assignee: string;
  closedDate: string;
  daysOpen: number;
}

export interface DelegationOpen {
  id: string;
  text: string;
  assignee: string;
  daysOpen: number;
  status: "overdue" | "in-progress";
}

// ─── Helpers ────────────────────────────────────────────

export function formatValue(value: number, unit: string): string {
  if (unit === "$") {
    if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
    if (value >= 1_000) return `$${Math.round(value / 1_000)}k`;
    return `$${value}`;
  }
  if (unit === "%") return `${value}%`;
  return `${value}`;
}

export function getProgressPercent(current: number, target: number): number {
  if (target <= 0) return 0;
  return Math.min(Math.round((current / target) * 100), 100);
}

// ─── Company Vision ─────────────────────────────────────

export const COMPANY_VISION = {
  yearly: "Hit $15M ARR and establish Pro Plan as the #1 AI agency licensing program",
  quarterly: "Scale to $1.5M/month in collected revenue with 40+ active AI clients",
  monthly: "Generate $1M+ this month, crack onboarding/show rates, hire key roles",
} as const;

// ─── Current-Month OKR Data ─────────────────────────────

export const MAY_OBJECTIVES: Objective[] = [
  {
    id: "obj-1",
    title: "Scale Revenue Through Pricing & Volume",
    department: "Marketing & Sales",
    departmentIcon: "MS",
    biggestConstraint: "1.35x ROAS on frontend ads, sales cycle too long, pricing leaves money on table",
    keyResults: [
      { id: "kr-1-1", title: "Monthly cash collected", owner: "Pat", ownerAvatar: "PD", current: 680000, target: 1000000, unit: "$", status: "atRisk", trend: "up", lastUpdated: "May 4", notes: "Pacing at 68% through Week 1" },
      { id: "kr-1-2", title: "Show rate on booked calls", owner: "Pat", ownerAvatar: "PD", current: 58, target: 68, unit: "%", status: "offTrack", trend: "flat", lastUpdated: "May 3", notes: "Need an SMS reminder sequence + a lead coordinator hire" },
      { id: "kr-1-3", title: "Ad spend deployed", owner: "Pat", ownerAvatar: "PD", current: 42000, target: 200000, unit: "$", status: "onTrack", trend: "up", lastUpdated: "May 4", notes: "Ramping. Need multiple faces, UGC creators on frontend" },
      { id: "kr-1-4", title: "CAC on paid ads", owner: "Pat", ownerAvatar: "PD", current: 5000, target: 3500, unit: "$", status: "offTrack", trend: "flat", lastUpdated: "May 3", notes: "Currently $5k. Need to get down to $3.5k or lower" },
      { id: "kr-1-5", title: "AI offer case studies shipped", owner: "Team", ownerAvatar: "TM", current: 0, target: 3, unit: "", status: "notStarted", trend: "flat", lastUpdated: "May 1", notes: "First 2-3 case studies needed this month" },
    ],
  },
  {
    id: "obj-2",
    title: "Build Operational Infrastructure for Scale",
    department: "Ops & Team",
    departmentIcon: "OT",
    biggestConstraint: "No accountability system, finance lead not fully ramped, hiring pipeline too slow",
    keyResults: [
      { id: "kr-2-1", title: "New closers hired", owner: "Pat", ownerAvatar: "PD", current: 0, target: 2, unit: "", status: "notStarted", trend: "flat", lastUpdated: "May 1" },
      { id: "kr-2-2", title: "New setters hired", owner: "Pat", ownerAvatar: "PD", current: 0, target: 2, unit: "", status: "notStarted", trend: "flat", lastUpdated: "May 1" },
      { id: "kr-2-3", title: "AI specialists hired", owner: "Pat", ownerAvatar: "PD", current: 0, target: 3, unit: "", status: "notStarted", trend: "flat", lastUpdated: "May 1", notes: "Need at least 3 to support 40+ clients this month" },
      { id: "kr-2-4", title: "OKR tracking system live", owner: "Kai", ownerAvatar: "KM", current: 50, target: 100, unit: "%", status: "onTrack", trend: "up", lastUpdated: "May 4", notes: "Building this right now" },
    ],
  },
  {
    id: "obj-3",
    title: "Drive Retention & Expansion Revenue",
    department: "Client Success",
    departmentIcon: "CS",
    biggestConstraint: "Not enough upsell pitches, CSM performance not visible, EOD reports lack structure",
    keyResults: [
      { id: "kr-3-1", title: "CSM upsell pitches per week", owner: "CSM Team", ownerAvatar: "CS", current: 3, target: 12, unit: "", status: "offTrack", trend: "flat", lastUpdated: "May 3", notes: "Not enough offers being pitched" },
      { id: "kr-3-2", title: "Recruiting cross-sell pushes", owner: "Avery", ownerAvatar: "AS", current: 0, target: 5, unit: "", status: "offTrack", trend: "flat", lastUpdated: "May 2", notes: "Cross-sell motion not being pushed yet" },
      { id: "kr-3-3", title: "EOD report structure revamp", owner: "Pat", ownerAvatar: "PD", current: 0, target: 100, unit: "%", status: "notStarted", trend: "flat", lastUpdated: "May 1", notes: "Need to fix structure to build CSM leaderboard" },
    ],
  },
  {
    id: "obj-4",
    title: "Productize & Systematize Delivery",
    department: "Product",
    departmentIcon: "PR",
    biggestConstraint: "No emergency SOP for underperforming clients, onboarding not templatized",
    keyResults: [
      { id: "kr-4-1", title: "Emergency client SOP built", owner: "Nina", ownerAvatar: "NB", current: 0, target: 100, unit: "%", status: "notStarted", trend: "flat", lastUpdated: "May 1", notes: "Protocol needed in Starter Plan for underperforming clients" },
      { id: "kr-4-2", title: "Templatizer agents built", owner: "Devon", ownerAvatar: "DE", current: 30, target: 100, unit: "%", status: "atRisk", trend: "up", lastUpdated: "May 3", notes: "Plus ramp-up process for new AI people" },
    ],
  },
];

// ─── CEO Priorities ─────────────────────────────────────

export const CEO_PRIORITIES: CEOPriority[] = [
  { id: "ceo-1", category: "big-rock", title: "Crack the onboarding process and hit 68%+ show rate", who: "Pat + Marketing", what: "Add SMS reminder sequences, hire a lead coordinator, multi-platform show-up flows", why: "Show rate is the #1 bottleneck. Every 10% improvement is ~$100k/mo", status: "atRisk", ice: { impact: 10, confidence: 7, ease: 5 } },
  { id: "ceo-2", category: "big-rock", title: "Roll out tiered pricing and stop leaving money on the table", who: "Pat", what: "New mixed pricing tiers, some clients should be paying $30k+ not $15k", why: "Scope creep is real. Pricing doesn't match value delivered", status: "atRisk", ice: { impact: 9, confidence: 8, ease: 6 } },
  { id: "ceo-3", category: "big-rock", title: "Spend $200k on ads with positive ROAS", who: "Pat + Marketing", what: "Heavy volume, multiple faces, UGC creators on frontend", why: "Need volume to hit $1M+ month. CAC must come down from $5k to $3.5k", status: "onTrack", ice: { impact: 10, confidence: 6, ease: 4 } },
  { id: "ceo-4", category: "main", title: "Hire 2 closers + 2 setters + 3 AI specialists", who: "Pat + Harlow", what: "Recruit and onboard 7 new team members this month", why: "Can't service 40+ clients without capacity", status: "notStarted", ice: { impact: 9, confidence: 5, ease: 3 } },
  { id: "ceo-5", category: "main", title: "Run in-person event with $1k OTO + audit pitch", who: "Pat", what: "Mid-month event, frontend $1k offer, pitch $1k audit at event", why: "In-person events convert at 3-5x digital. Need case studies", status: "onTrack", ice: { impact: 8, confidence: 7, ease: 6 } },
  { id: "ceo-6", category: "main", title: "Fix Casey Morgan's cash per call", who: "Pat", what: "Audit calls, identify why cash/call is low, fix scripting or lead quality", why: "Direct revenue impact. Closer underperforming", status: "offTrack", ice: { impact: 7, confidence: 8, ease: 7 } },
  { id: "ceo-7", category: "delegated", title: "Build unified Command Center with OKRs + strategy", who: "Kai", what: "Replace the project-board + OKR tools with one custom dashboard", why: "No one uses the old tools, need a single source of truth", status: "onTrack", ice: { impact: 8, confidence: 9, ease: 7 } },
  { id: "ceo-8", category: "delegated", title: "Emergency client SOP in Starter Plan", who: "Nina", what: "Build protocol for underperforming clients", why: "No process when clients aren't getting results", status: "notStarted", ice: { impact: 7, confidence: 6, ease: 5 } },
  { id: "ceo-9", category: "delegated", title: "Templatizer agents + AI specialist ramp-up process", who: "Devon", what: "Build template library and standardized onboarding for new AI builders", why: "Can't scale delivery without repeatability", status: "atRisk", ice: { impact: 8, confidence: 7, ease: 5 } },
];

// ─── Team ───────────────────────────────────────────────

export const TEAM: TeamMember[] = [
  { id: "pat", name: "Pat", initials: "PD", role: "CEO", department: "Leadership", color: "#3b82f6" },
  { id: "skylar", name: "Skylar", initials: "SV", role: "EA", department: "Operations", color: "#8b5cf6" },
  { id: "nina", name: "Nina", initials: "NB", role: "Ops Manager", department: "Operations", color: "#ec4899" },
  { id: "harlow", name: "Harlow", initials: "HR", role: "Recruiter", department: "Operations", color: "#10b981" },
  { id: "casey", name: "Casey Morgan", initials: "CM", role: "Closer", department: "Sales", color: "#ef4444" },
  { id: "theo", name: "Theo", initials: "TR", role: "Content", department: "Marketing", color: "#06b6d4" },
  { id: "eli", name: "Eli", initials: "ET", role: "Growth", department: "Marketing", color: "#84cc16" },
  { id: "kai", name: "Kai", initials: "KM", role: "AI Dev", department: "Product", color: "#f97316" },
  { id: "devon", name: "Devon Ellis", initials: "DE", role: "AI Specialist", department: "Product", color: "#f59e0b" },
  { id: "avery", name: "Avery", initials: "AS", role: "CSM", department: "Client Success", color: "#a855f7" },
];

// ─── Sprint Tasks ───────────────────────────────────────

export const INITIAL_SPRINT_TASKS: SprintTask[] = [
  { id: "c1", title: "Record 3 new ad creatives", status: "in-progress", priority: "urgent", dueDate: "Mon", department: "Marketing", assignee: "Pat", initials: "PD", color: "#3b82f6", linkedKR: "Ad spend → $200k" },
  { id: "c2", title: "Roll out tiered pricing model", status: "todo", priority: "urgent", dueDate: "Wed", department: "Sales", assignee: "Pat", initials: "PD", color: "#3b82f6", linkedKR: "Monthly cash → $1M" },
  { id: "c3", title: "1-on-1 with Casey — fix cash per call", status: "todo", priority: "high", dueDate: "Tue", department: "Sales", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "a1", title: "Expense audit — cancel unused subs", status: "todo", priority: "high", dueDate: "Fri", department: "Operations", assignee: "Skylar", initials: "SV", color: "#8b5cf6" },
  { id: "a2", title: "Income dump accounts setup", status: "in-progress", priority: "high", dueDate: "Wed", department: "Operations", assignee: "Skylar", initials: "SV", color: "#8b5cf6" },
  { id: "a3", title: "Cut Slack cost $1.5k", status: "blocked", priority: "urgent", dueDate: "Wed", department: "Operations", assignee: "Skylar", initials: "SV", color: "#8b5cf6" },
  { id: "k1", title: "Get attribution to 100% accuracy", status: "in-progress", priority: "high", dueDate: "Mon", department: "Product", assignee: "Kai", initials: "KM", color: "#f97316" },
  { id: "ax1", title: "Done-with-you course — Module 4", status: "in-progress", priority: "high", dueDate: "Fri", department: "Product", assignee: "Devon Ellis", initials: "DE", color: "#f59e0b" },
  { id: "m1", title: "Weekly content plan — 2 YT, 8 IG", status: "in-progress", priority: "high", dueDate: "Tue", department: "Marketing", assignee: "Theo", initials: "TR", color: "#06b6d4" },
  { id: "mn1", title: "Post 2 closer job listings", status: "todo", priority: "high", dueDate: "Tue", department: "Operations", assignee: "Harlow", initials: "HR", color: "#10b981" },
  { id: "mn2", title: "Screen AI specialist candidates", status: "in-progress", priority: "high", dueDate: "Thu", department: "Operations", assignee: "Harlow", initials: "HR", color: "#10b981" },
  { id: "al1", title: "Push recruiting cross-sell to 5 clients", status: "todo", priority: "high", dueDate: "Fri", department: "Client Success", assignee: "Avery", initials: "AS", color: "#a855f7" },
  { id: "al2", title: "CSM upsell pitches — 3 this week", status: "in-progress", priority: "high", dueDate: "Fri", department: "Client Success", assignee: "Avery", initials: "AS", color: "#a855f7" },
  { id: "r1", title: "Onboarding flow documentation", status: "in-progress", priority: "medium", dueDate: "Wed", department: "Operations", assignee: "Nina", initials: "NB", color: "#ec4899" },
  { id: "r2", title: "Weekly team standup notes", status: "done", priority: "low", dueDate: "Mon", department: "Operations", assignee: "Nina", initials: "NB", color: "#ec4899" },
  { id: "s1", title: "Set up a UGC sourcing account", status: "todo", priority: "medium", dueDate: "Fri", department: "Marketing", assignee: "Eli", initials: "ET", color: "#84cc16" },
];

// ─── Weekly Review Data ─────────────────────────────────

export const COMPLETED_TASKS: CompletedTask[] = [
  { id: "1", text: "Record 3 new ad creatives — multiple angles", completedDate: "May 2", category: "Marketing" },
  { id: "2", text: "Review tiered pricing model doc", completedDate: "Apr 29", category: "Product" },
  { id: "3", text: "1-on-1 with Casey Morgan — fix cash per call", completedDate: "Apr 30", category: "Sales" },
  { id: "4", text: "Audit 1 AI ROI onboarding call", completedDate: "May 1", category: "Sales" },
  { id: "5", text: "Morning workflow — 20 mins (5/5 days)", completedDate: "Daily", category: "Personal" },
  { id: "6", text: "Review SMS reminder sequence plan", completedDate: "May 1", category: "Operations" },
  { id: "7", text: "In-person event — finalize ad assets", completedDate: "May 3", category: "Marketing" },
  { id: "8", text: "Send a client their ROI audit", completedDate: "Apr 29", category: "Client Success" },
  { id: "9", text: "Connect the AI assistant to the Slack bot", completedDate: "May 2", category: "Product" },
  { id: "10", text: "Plan internal webinar for Pro Plan next week", completedDate: "May 3", category: "Content" },
];

export const DELEGATIONS_CLOSED: DelegationClosed[] = [
  { id: "1", text: "Weekly team standup notes", assignee: "Nina", closedDate: "May 1", daysOpen: 2 },
  { id: "2", text: "Done-with-you course Module 4 update", assignee: "Devon Ellis", closedDate: "May 3", daysOpen: 5 },
];

export const DELEGATIONS_OPEN: DelegationOpen[] = [
  { id: "1", text: "Expense audit — cancel unused subs", assignee: "Skylar", daysOpen: 3, status: "overdue" },
  { id: "2", text: "Set up income dump accounts (team + Pro Plan)", assignee: "Skylar", daysOpen: 6, status: "in-progress" },
  { id: "3", text: "Cut Slack cost $1.5k — move to Slack Connect", assignee: "Skylar", daysOpen: 2, status: "overdue" },
  { id: "4", text: "Get attribution to 100% accuracy", assignee: "Kai", daysOpen: 6, status: "in-progress" },
];

export const WEEK_STATS = {
  tasksCompleted: 10,
  tasksPlanned: 14,
  delegationsSent: 8,
  delegationsClosed: 2,
  nonNegotiableHitRate: 80,
  avgTasksPerDay: 2.0,
} as const;

// ─── Completed Tasks Archive ────────────────────────────

export type CompletedSource =
  | "big3"
  | "quick-fire"
  | "sprint-task"
  | "delegation"
  | "key-result";

export interface CompletedItem {
  id: string;
  source: CompletedSource;
  title: string;
  completedDate: string; // ISO YYYY-MM-DD
  category?: string;
  assignee?: string;
  initials?: string;
  color?: string;
  daysToClose?: number;
  metricSummary?: string;
  linkedKR?: string;
}

// Today is 2026-05-17. Six weeks of mock data spanning Apr 6 - May 17.
// Weeks (Mon-Sun):
//   May 11-17, May 4-10, Apr 27-May 3, Apr 20-26, Apr 13-19, Apr 6-12
export const COMPLETED_HISTORY: CompletedItem[] = [
  // ── Week of May 11-17 ──
  { id: "ch-1", source: "big3", title: "Lock in Q2 board deck and review with finance", completedDate: "2026-05-17", category: "Leadership", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-2", source: "sprint-task", title: "Record 3 new ad creatives — multi-angle", completedDate: "2026-05-16", category: "Marketing", assignee: "Pat", initials: "PD", color: "#3b82f6", linkedKR: "Ad spend → $200k" },
  { id: "ch-3", source: "quick-fire", title: "Update website with new GHL calendar links", completedDate: "2026-05-16", category: "Operations", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-4", source: "delegation", title: "Done-with-you course Module 4 final QA", completedDate: "2026-05-15", category: "Product", assignee: "Devon Ellis", initials: "DE", color: "#f59e0b", daysToClose: 5 },
  { id: "ch-5", source: "key-result", title: "Show rate on booked calls hit 62%", completedDate: "2026-05-15", category: "Sales", assignee: "Pat", initials: "PD", color: "#3b82f6", metricSummary: "58% → 62%", linkedKR: "Show rate → 68%" },
  { id: "ch-6", source: "sprint-task", title: "Onboarding flow documentation v2", completedDate: "2026-05-14", category: "Operations", assignee: "Nina", initials: "NB", color: "#ec4899" },
  { id: "ch-7", source: "big3", title: "Roll out tiered pricing across all closers", completedDate: "2026-05-13", category: "Sales", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-8", source: "quick-fire", title: "attribution accuracy spot-check session", completedDate: "2026-05-12", category: "Product", assignee: "Kai", initials: "KM", color: "#f97316" },
  { id: "ch-9", source: "delegation", title: "Expense audit — Q2 subscriptions", completedDate: "2026-05-11", category: "Operations", assignee: "Skylar", initials: "SV", color: "#8b5cf6", daysToClose: 4 },

  // ── Week of May 4-10 ──
  { id: "ch-10", source: "key-result", title: "Ad spend deployed crossed $80k", completedDate: "2026-05-10", category: "Marketing", assignee: "Pat", initials: "PD", color: "#3b82f6", metricSummary: "$42k → $80k", linkedKR: "Ad spend → $200k" },
  { id: "ch-11", source: "big3", title: "1-on-1 with Casey — fix cash per call", completedDate: "2026-05-09", category: "Sales", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-12", source: "sprint-task", title: "Screen AI specialist candidates (round 2)", completedDate: "2026-05-08", category: "Operations", assignee: "Harlow", initials: "HR", color: "#10b981" },
  { id: "ch-13", source: "quick-fire", title: "Finish onboarding deck", completedDate: "2026-05-08", category: "Content", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-14", source: "delegation", title: "Income dump accounts (team + Pro Plan)", completedDate: "2026-05-07", category: "Operations", assignee: "Skylar", initials: "SV", color: "#8b5cf6", daysToClose: 6 },
  { id: "ch-15", source: "sprint-task", title: "Weekly content plan — 2 YT, 8 IG", completedDate: "2026-05-06", category: "Marketing", assignee: "Theo", initials: "TR", color: "#06b6d4" },
  { id: "ch-16", source: "big3", title: "In-person event — finalize ad assets", completedDate: "2026-05-05", category: "Marketing", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-17", source: "key-result", title: "CSM upsell pitches — 6 sent this week", completedDate: "2026-05-04", category: "Client Success", assignee: "Avery", initials: "AS", color: "#a855f7", metricSummary: "3 → 6 / wk", linkedKR: "CSM upsell pitches" },

  // ── Week of Apr 27 - May 3 ──
  { id: "ch-18", source: "sprint-task", title: "Plan internal webinar for Pro Plan", completedDate: "2026-05-03", category: "Content", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-19", source: "quick-fire", title: "Connect the AI assistant to the Slack bot", completedDate: "2026-05-02", category: "Product", assignee: "Kai", initials: "KM", color: "#f97316" },
  { id: "ch-20", source: "delegation", title: "Weekly team standup notes", completedDate: "2026-05-01", category: "Operations", assignee: "Nina", initials: "NB", color: "#ec4899", daysToClose: 2 },
  { id: "ch-21", source: "big3", title: "Audit 1 AI ROI onboarding call", completedDate: "2026-04-30", category: "Sales", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-22", source: "sprint-task", title: "Send a client their ROI audit", completedDate: "2026-04-29", category: "Client Success", assignee: "Avery", initials: "AS", color: "#a855f7" },
  { id: "ch-23", source: "key-result", title: "Templatizer agents — 60% built", completedDate: "2026-04-28", category: "Product", assignee: "Devon Ellis", initials: "DE", color: "#f59e0b", metricSummary: "30% → 60%", linkedKR: "Templatizer agents" },
  { id: "ch-24", source: "quick-fire", title: "Review SMS reminder sequence plan", completedDate: "2026-04-27", category: "Operations", assignee: "Pat", initials: "PD", color: "#3b82f6" },

  // ── Week of Apr 20-26 ──
  { id: "ch-25", source: "big3", title: "Hire kickoff with Harlow — closer pipeline", completedDate: "2026-04-26", category: "Operations", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-26", source: "sprint-task", title: "Post 2 closer job listings", completedDate: "2026-04-25", category: "Operations", assignee: "Harlow", initials: "HR", color: "#10b981" },
  { id: "ch-27", source: "delegation", title: "Cut Slack cost — moved to Slack Connect", completedDate: "2026-04-24", category: "Operations", assignee: "Skylar", initials: "SV", color: "#8b5cf6", daysToClose: 7 },
  { id: "ch-28", source: "quick-fire", title: "Plan guest speaker for the webinar", completedDate: "2026-04-23", category: "Content", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-29", source: "key-result", title: "Monthly cash collected $480k", completedDate: "2026-04-22", category: "Sales", assignee: "Pat", initials: "PD", color: "#3b82f6", metricSummary: "$320k → $480k", linkedKR: "Monthly cash → $1M" },
  { id: "ch-30", source: "sprint-task", title: "Set up a UGC sourcing account", completedDate: "2026-04-21", category: "Marketing", assignee: "Eli", initials: "ET", color: "#84cc16" },
  { id: "ch-31", source: "big3", title: "Strategy offsite prep — Q2 priorities", completedDate: "2026-04-20", category: "Leadership", assignee: "Pat", initials: "PD", color: "#3b82f6" },

  // ── Week of Apr 13-19 ──
  { id: "ch-32", source: "delegation", title: "Corporate card approval", completedDate: "2026-04-19", category: "Operations", assignee: "Skylar", initials: "SV", color: "#8b5cf6", daysToClose: 4 },
  { id: "ch-33", source: "sprint-task", title: "Review tiered pricing model doc", completedDate: "2026-04-18", category: "Product", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-34", source: "quick-fire", title: "1-on-1 with two reps on AI offer", completedDate: "2026-04-17", category: "Sales", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-35", source: "key-result", title: "CAC down to $4,200", completedDate: "2026-04-16", category: "Marketing", assignee: "Pat", initials: "PD", color: "#3b82f6", metricSummary: "$5,000 → $4,200", linkedKR: "CAC → $3.5k" },
  { id: "ch-36", source: "big3", title: "Push finance dashboards live", completedDate: "2026-04-14", category: "Operations", assignee: "Pat", initials: "PD", color: "#3b82f6" },

  // ── Week of Apr 6-12 ──
  { id: "ch-37", source: "sprint-task", title: "Recruiting cross-sell to 3 clients", completedDate: "2026-04-12", category: "Client Success", assignee: "Avery", initials: "AS", color: "#a855f7" },
  { id: "ch-38", source: "delegation", title: "Emergency client SOP — first draft", completedDate: "2026-04-10", category: "Product", assignee: "Nina", initials: "NB", color: "#ec4899", daysToClose: 8 },
  { id: "ch-39", source: "quick-fire", title: "SMS reminder sequence kickoff call", completedDate: "2026-04-08", category: "Operations", assignee: "Pat", initials: "PD", color: "#3b82f6" },
  { id: "ch-40", source: "key-result", title: "OKR tracking system 30% built", completedDate: "2026-04-07", category: "Product", assignee: "Kai", initials: "KM", color: "#f97316", metricSummary: "0% → 30%", linkedKR: "OKR tracking system" },
];

export function getCompletedItems(opts: {
  from?: string;
  to?: string;
  sources?: CompletedSource[];
}): CompletedItem[] {
  const { from, to, sources } = opts;
  return COMPLETED_HISTORY.filter((item) => {
    if (from && item.completedDate < from) return false;
    if (to && item.completedDate > to) return false;
    if (sources && sources.length > 0 && !sources.includes(item.source)) return false;
    return true;
  }).sort((a, b) => b.completedDate.localeCompare(a.completedDate));
}
