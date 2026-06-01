// Cross-team Coaching feed. Pat's single place to see every recent
// coaching session across the whole sales team, plus a top-of-page
// alert for overdue 48h action items.
//
// Filters: closer dropdown, week window, "open items only" toggle.
// Click a closer name → drills into their full Coaching tab.

'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ClipboardCheck, ExternalLink, Clock, CheckCircle2, AlertTriangle,
  Loader2, Plus, Video, GraduationCap, ChevronDown, ChevronUp, FileText, Pencil,
} from 'lucide-react';
import { useTeamLinkBase } from '@/lib/sales/use-team-link-base';

type DimensionScores = Record<string, { score: number | null; notes: string | null }>;

interface CoachingLog {
  id: string;
  closer_email: string;
  call_date: string;
  prospect_name: string | null;
  prospect_email: string | null;
  grain_recording_url: string | null;
  call_outcome: string | null;
  overall_score: number | null;
  dimension_scores: DimensionScores;
  pros: string | null;
  feedback: string | null;
  summary: string | null;
  coached_by: string;
  created_at: string;
}

interface ActionItem {
  id: string;
  closer_email: string;
  coaching_log_id: string | null;
  description: string;
  due_at: string;
  status: 'open' | 'checked_in' | 'completed' | 'overdue' | 'skipped';
  check_in_note: string | null;
  checked_in_at: string | null;
  completed_at: string | null;
}

interface CloserProfile {
  closer_email: string;
  full_name: string;
  avatar_url: string | null;
  role: string;
  offer: string | null;
}

interface Dimension { key: string; label: string; hint: string }

/**
 * Sales call recording surfaced under team-wide Coaching — pulled from
 * t04 with coaching-log join so each row knows whether it's been graded.
 * Mirrors CallRecordingItem in lib/sales/closer-coaching.ts.
 */
interface CallRecording {
  id: string;
  source: string;
  call_date: string;
  call_title: string | null;
  prospect_name: string | null;
  closer_email: string | null;
  duration_min: number | null;
  recording_url: string | null;
  transcript_url: string | null;
  qual_score: number | null;
  qual_summary: string | null;
  motivation_to_show: string | null;
  pain_points: string[] | null;
  desires_goals: string[] | null;
  objections: string[] | null;
  buying_questions: string[] | null;
  why_didnt_close: string | null;
  offer: string | null;
  coaching_log_id: string | null;
  coaching_log_score: number | null;
}

interface OverviewResponse {
  logs: CoachingLog[];
  action_items: ActionItem[];
  overdue_items: ActionItem[];
  profiles: Record<string, CloserProfile>;
  dimensions: Dimension[];
  call_recordings?: CallRecording[];
  schema_missing: boolean;
}

function closerSlug(email: string): string {
  return email.toLowerCase().split('@')[0].replace(/\./g, '-');
}
function fmtDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso.length > 10 ? iso : iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

type WeekFilter = 'all' | 'this' | 'last';

function mondayOf(d: Date): Date {
  const day = d.getDay();
  const offset = day === 0 ? 6 : day - 1;
  const m = new Date(d);
  m.setDate(d.getDate() - offset);
  m.setHours(0, 0, 0, 0);
  return m;
}
function isoDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function CallCoachingView() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [closerFilter, setCloserFilter] = useState<string>('all');
  const [weekFilter, setWeekFilter] = useState<WeekFilter>('all');
  const [openItemsOnly, setOpenItemsOnly] = useState(false);
  // Stay inside /h/<token>/... when this view is rendered on the public
  // manager share link. Falls back to /sales/team internally.
  const linkBase = useTeamLinkBase();

  useEffect(() => {
    setLoading(true);
    setErr(null);
    fetch('/api/sales/coaching-overview')
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'load failed');
        return j as OverviewResponse;
      })
      .then(setData)
      .catch(e => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }, []);

  const maxScore = (data?.dimensions.length ?? 15) * 10;

  const visibleLogs = useMemo(() => {
    if (!data) return [];
    const today = new Date();
    const thisMonday = mondayOf(today);
    const lastMonday = new Date(thisMonday); lastMonday.setDate(thisMonday.getDate() - 7);
    const lastSunday = new Date(thisMonday); lastSunday.setDate(thisMonday.getDate() - 1);
    const thisSunday = new Date(thisMonday); thisSunday.setDate(thisMonday.getDate() + 6);

    return data.logs.filter(l => {
      if (closerFilter !== 'all' && l.closer_email.toLowerCase() !== closerFilter) return false;
      if (weekFilter === 'this' && (l.call_date < isoDate(thisMonday) || l.call_date > isoDate(thisSunday))) return false;
      if (weekFilter === 'last' && (l.call_date < isoDate(lastMonday) || l.call_date > isoDate(lastSunday))) return false;
      if (openItemsOnly) {
        const items = data.action_items.filter(a => a.coaching_log_id === l.id);
        const allDone = items.length > 0 && items.every(a => a.status === 'completed' || a.status === 'skipped');
        if (allDone || items.length === 0) return false;
      }
      return true;
    });
  }, [data, closerFilter, weekFilter, openItemsOnly]);

  const closerOptions = useMemo(() => {
    if (!data) return [];
    return Object.values(data.profiles)
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [data]);

  if (loading && !data) {
    return (
      <div className="min-h-screen flex items-center justify-center text-white/40 text-sm">
        <Loader2 size={16} className="animate-spin mr-2" /> Loading coaching feed…
      </div>
    );
  }
  if (err) {
    return (
      <div className="px-6 py-5 max-w-[1400px] mx-auto">
        <div className="bg-rose-900/40 border border-rose-600 rounded px-4 py-2 text-sm text-rose-100">⚠ {err}</div>
      </div>
    );
  }
  if (!data) return null;

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-3">
            <ClipboardCheck size={22} className="text-blue-400" /> Call Coaching
          </h1>
          <p className="text-sm text-white/40 mt-1">
            Teach to Learn — grade calls, track action items, monitor implementation.
          </p>
        </div>
        {/* New Session — when a closer is filtered, deep-link to their
            coaching tab with ?new=1 so the modal opens on arrival.
            Otherwise show as disabled with a hint to pick a closer. */}
        {closerFilter !== 'all' ? (
          <Link
            href={`${linkBase}/${closerSlug(closerFilter)}?tab=coaching&new=1`}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-blue-600 text-sm font-medium text-white hover:bg-blue-500"
          >
            <Plus size={14}/> New Session
          </Link>
        ) : (
          <button
            type="button"
            disabled
            title="Pick a closer from the dropdown below first"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-blue-600/30 text-sm font-medium text-white/40 cursor-not-allowed"
          >
            <Plus size={14}/> New Session
          </button>
        )}
      </div>

      {data.schema_missing && (
        <div className="bg-amber-900/40 border border-amber-700 rounded-lg p-3 text-xs text-amber-100 flex items-start gap-2">
          <AlertTriangle size={14} className="text-amber-400 mt-0.5 flex-shrink-0" />
          <div>
            <div className="font-semibold text-amber-200">Coaching tables not set up yet</div>
            <div className="mt-0.5">Apply <code className="font-mono bg-black/40 px-1 rounded">supabase/migrations/0058_coaching.sql</code> to enable.</div>
          </div>
        </div>
      )}

      {/* Filter bar */}
      <div className="flex items-center gap-3 flex-wrap">
        <select value={closerFilter} onChange={(e) => setCloserFilter(e.target.value)}
          className="px-3 py-2 rounded-md border border-white/[0.08] bg-transparent text-sm text-white/70 outline-none">
          <option value="all">All Closers</option>
          {closerOptions.map(p => (
            <option key={p.closer_email} value={p.closer_email}>{p.full_name}</option>
          ))}
        </select>
        <select value={weekFilter} onChange={(e) => setWeekFilter(e.target.value as WeekFilter)}
          className="px-3 py-2 rounded-md border border-white/[0.08] bg-transparent text-sm text-white/70 outline-none">
          <option value="all">All Weeks</option>
          <option value="this">This Week</option>
          <option value="last">Last Week</option>
        </select>
        <button
          onClick={() => setOpenItemsOnly(o => !o)}
          className={`px-3 py-2 rounded-md border text-sm font-medium transition-colors ${
            openItemsOnly
              ? 'border-amber-500/30 text-amber-400 bg-amber-500/5'
              : 'border-white/[0.08] text-white/40 hover:text-white/70'
          }`}
        >
          Open Items Only
          {data.overdue_items.length > 0 && (
            <span className="ml-1.5 text-[10px] bg-rose-500/20 text-rose-400 px-1.5 py-0.5 rounded-full">
              {data.overdue_items.length} overdue
            </span>
          )}
        </button>
      </div>

      {/* Overdue alert */}
      {data.overdue_items.length > 0 && (
        <div className="rounded-xl border border-rose-500/15 bg-rose-500/5 p-5">
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle size={16} className="text-rose-400" />
            <h3 className="text-sm font-semibold text-rose-400">
              Overdue Action Items ({data.overdue_items.length})
            </h3>
            <span className="text-xs text-rose-400/50">48h+ without check-in</span>
          </div>
          <div className="space-y-2">
            {data.overdue_items.slice(0, 8).map(item => {
              const p = data.profiles[item.closer_email.toLowerCase()];
              const log = data.logs.find(l => l.id === item.coaching_log_id);
              return (
                <div key={item.id} className="flex items-start gap-3 rounded-lg border border-rose-500/10 bg-rose-500/5 p-3">
                  <Clock size={14} className="text-rose-400 mt-0.5 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                      <Link
                        href={`${linkBase}/${closerSlug(item.closer_email)}`}
                        className="text-xs font-semibold text-rose-300 hover:text-rose-200"
                      >
                        {p?.full_name ?? item.closer_email}
                      </Link>
                      {log && (
                        <span className="text-[10px] text-rose-400/40">
                          assigned {fmtDate(log.call_date)} · due {fmtDate(item.due_at)}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-white/70">&ldquo;{item.description}&rdquo;</p>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded">
                    OVERDUE
                  </span>
                </div>
              );
            })}
            {data.overdue_items.length > 8 && (
              <div className="text-xs text-rose-400/60 text-center py-1">
                +{data.overdue_items.length - 8} more — drill into a closer to see the full list
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sales Call Recordings — every t04 call across the whole team
          so the manager can pick what to audit without drilling into a
          closer first. Pat 2026-05-19 — mirrors the per-closer
          section in CloserCoachingTab but team-wide + filterable by
          the same closer dropdown above. */}
      <TeamSalesCallRecordings
        calls={data.call_recordings ?? []}
        profiles={data.profiles}
        closerFilter={closerFilter}
        linkBase={linkBase}
      />

      {/* Sessions table */}
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] overflow-hidden">
        <div className="px-5 py-3 border-b border-white/[0.06] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">Recent Sessions</h3>
          <span className="text-xs text-white/30">{visibleLogs.length} showing</span>
        </div>
        {visibleLogs.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-white/40">
            {data.logs.length === 0
              ? 'No coaching sessions yet. Drill into a closer\'s profile to create one.'
              : 'No sessions match these filters.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] bg-white/[0.01]">
                  <th className="text-left px-5 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Date</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Closer</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Prospect</th>
                  <th className="text-center px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Score</th>
                  <th className="text-center px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Grade</th>
                  <th className="text-center px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Actions</th>
                  <th className="text-right px-5 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Recording</th>
                </tr>
              </thead>
              <tbody>
                {visibleLogs.map(log => {
                  const p = data.profiles[log.closer_email.toLowerCase()];
                  const items = data.action_items.filter(a => a.coaching_log_id === log.id);
                  const done = items.filter(a => a.status === 'completed').length;
                  const total = items.length;
                  const hasOverdue = items.some(a => a.status === 'overdue');
                  const allDone = total > 0 && done === total;
                  const pct = log.overall_score != null ? Math.round((log.overall_score / maxScore) * 100) : null;

                  return (
                    <tr key={log.id} className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors">
                      <td className="px-5 py-3.5 text-white/60 tabular-nums whitespace-nowrap">{fmtDate(log.call_date)}</td>
                      <td className="px-4 py-3.5">
                        <Link href={`${linkBase}/${closerSlug(log.closer_email)}`}
                          className="text-white font-medium hover:text-blue-300 transition-colors">
                          {p?.full_name ?? log.closer_email}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 text-white/60">{log.prospect_name ?? '—'}</td>
                      <td className="px-4 py-3.5 text-center tabular-nums">
                        <span className="text-white font-semibold">{log.overall_score ?? '—'}</span>
                        <span className="text-white/30">/{maxScore}</span>
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        {pct != null ? (
                          <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                            pct >= 75 ? 'bg-emerald-500/10 text-emerald-400' :
                            pct >= 55 ? 'bg-amber-500/10 text-amber-400' :
                                        'bg-rose-500/10 text-rose-400'
                          }`}>
                            {pct}%
                          </span>
                        ) : (
                          <span className="text-white/30 text-xs">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        {total > 0 ? (
                          <span className={`inline-flex items-center justify-center gap-1.5 text-xs font-medium ${
                            allDone ? 'text-emerald-400' :
                            hasOverdue ? 'text-rose-400' : 'text-amber-400'
                          }`}>
                            {allDone ? <CheckCircle2 size={13}/> :
                             hasOverdue ? <AlertTriangle size={13}/> :
                             <Clock size={13}/>}
                            {done}/{total}
                          </span>
                        ) : (
                          <span className="text-white/30 text-xs">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {log.grain_recording_url ? (
                          <a href={log.grain_recording_url} target="_blank" rel="noreferrer"
                            className="text-blue-400 hover:text-blue-300 inline-flex">
                            <ExternalLink size={13}/>
                          </a>
                        ) : (
                          <span className="text-white/20">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Team-wide Sales Call Recordings ────────────────────────────────────
//
// Pat 2026-05-19. "I want to see a breakdown of each of their calls
// so I know which calls are worth auditing." Team-level version of the
// per-closer SalesCallRecordingsSection in CloserCoachingTab.
//
// Differences from the per-closer view:
//   • Each row shows the CLOSER's name + avatar (since this view spans
//     the whole team)
//   • Inherits the closer dropdown filter from the parent
//   • "Grade this call" deep-links to /sales/team/<slug>?tab=coaching
//     instead of opening the modal inline (the modal lives on the
//     closer page; this view's job is browse + route to grading)

const fmtCallDate = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

function TeamSalesCallRecordings({
  calls, profiles, closerFilter, linkBase,
}: {
  calls: CallRecording[];
  profiles: Record<string, CloserProfile>;
  closerFilter: string;
  linkBase: string;
}) {
  // Pat 2026-05-19: hide non-sales calls (< 15 min) by default.
  // A 10-min Fathom isn't a real sales call. "Show short" brings them back.
  const MIN_SALES_CALL_MIN = 15;
  const [filter, setFilter] = useState<'all' | 'ungraded' | 'graded'>('all');
  const [showShort, setShowShort] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Apply closer + duration filter together first.
  const eligible = useMemo(() => {
    let list = calls;
    if (closerFilter !== 'all') {
      list = list.filter(c => (c.closer_email ?? '').toLowerCase() === closerFilter);
    }
    if (!showShort) list = list.filter(c => (c.duration_min ?? 0) >= MIN_SALES_CALL_MIN);
    return list;
  }, [calls, closerFilter, showShort]);

  const filtered = useMemo(() => {
    if (filter === 'ungraded') return eligible.filter(c => !c.coaching_log_id);
    if (filter === 'graded')   return eligible.filter(c => !!c.coaching_log_id);
    return eligible;
  }, [eligible, filter]);

  const ungradedCount = useMemo(() => eligible.filter(c => !c.coaching_log_id).length, [eligible]);
  const gradedCount   = useMemo(() => eligible.filter(c => !!c.coaching_log_id).length, [eligible]);
  const totalCount    = eligible.length;
  // How many we hid because of the short-call filter (within the closer slice).
  const hiddenShort   = useMemo(() => {
    if (showShort) return 0;
    const scoped = closerFilter === 'all'
      ? calls
      : calls.filter(c => (c.closer_email ?? '').toLowerCase() === closerFilter);
    return scoped.length - eligible.length;
  }, [calls, closerFilter, eligible.length, showShort]);

  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] overflow-hidden">
      <div className="px-5 py-3 border-b border-white/[0.06] flex items-center justify-between flex-wrap gap-3">
        <h3 className="text-sm font-semibold text-white inline-flex items-center gap-2">
          <Video size={14} className="text-blue-400" /> Sales Call Recordings
          <span className="text-white/30 font-normal">
            {totalCount} sales call{totalCount === 1 ? '' : 's'}
            {hiddenShort > 0 && <span className="text-white/20"> · {hiddenShort} short hidden</span>}
          </span>
        </h3>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowShort(s => !s)}
            className={`text-[11px] px-2.5 py-1 rounded border transition-colors ${
              showShort
                ? 'bg-amber-900/30 text-amber-200 border-amber-700/40'
                : 'bg-black/30 text-white/40 border-white/[0.08] hover:bg-white/[0.04] hover:text-white/70'
            }`}
            title={`Default hides calls under ${MIN_SALES_CALL_MIN} min (setter quals, ghosts, no-shows)`}
          >
            {showShort ? 'Showing short calls' : `Hide short (< ${MIN_SALES_CALL_MIN} min)`}
          </button>
          <div className="inline-flex rounded-md border border-white/[0.08] overflow-hidden text-[11px]">
            <FilterChip active={filter === 'all'}      onClick={() => setFilter('all')}      label={`All · ${totalCount}`} />
            <FilterChip active={filter === 'ungraded'} onClick={() => setFilter('ungraded')} label={`Ungraded · ${ungradedCount}`} />
            <FilterChip active={filter === 'graded'}   onClick={() => setFilter('graded')}   label={`Graded · ${gradedCount}`} />
          </div>
        </div>
      </div>
      {totalCount === 0 ? (
        <div className="px-5 py-10 text-center text-sm text-white/40">
          No call recordings synced yet.
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-5 py-10 text-center text-sm text-white/40">
          No calls match the <span className="text-white/60">{filter}</span> filter.
        </div>
      ) : (
        <div className="divide-y divide-white/[0.04]">
          {filtered.slice(0, 50).map(call => (
            <TeamCallRow
              key={call.id}
              call={call}
              profile={call.closer_email ? profiles[call.closer_email.toLowerCase()] : undefined}
              expanded={expandedId === call.id}
              onToggle={() => setExpandedId(expandedId === call.id ? null : call.id)}
              linkBase={linkBase}
            />
          ))}
          {filtered.length > 50 && (
            <div className="px-5 py-3 text-center text-xs text-white/30">
              Showing 50 of {filtered.length}. Use the closer dropdown or filter chips to narrow.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-2.5 py-1 transition-colors font-medium ${
        active
          ? 'bg-blue-600/20 text-blue-300'
          : 'bg-black/30 text-white/40 hover:bg-white/[0.04] hover:text-white/70'
      }`}
    >
      {label}
    </button>
  );
}

function TeamCallRow({
  call, profile, expanded, onToggle, linkBase,
}: {
  call: CallRecording;
  profile?: CloserProfile;
  expanded: boolean;
  onToggle: () => void;
  linkBase: string;
}) {
  const qs = call.qual_score;
  const badgeTone = qs == null
    ? 'bg-white/[0.04] text-white/40'
    : qs >= 7 ? 'bg-emerald-900/40 text-emerald-200 border border-emerald-700/30'
    : qs >= 4 ? 'bg-amber-900/30 text-amber-200 border border-amber-700/30'
    : 'bg-rose-900/30 text-rose-200 border border-rose-700/30';

  const graded = !!call.coaching_log_id;
  const gradeScore = call.coaching_log_score;
  const closerSlugStr = call.closer_email ? closerSlug(call.closer_email) : '';
  const coachingHref = closerSlugStr ? `${linkBase}/${closerSlugStr}?tab=coaching` : null;

  return (
    <div>
      {/* Pat 2026-05-19 — was a <button> wrapping <a>/<Link> children
          which is invalid HTML; React threw "Application error: a
          client-side exception has occurred" on row click. Now a div
          with role=button so nested interactive children (Recording
          link, Grade/Edit Links) render legally. */}
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}
        className="w-full flex items-center gap-3 px-5 py-3 hover:bg-white/[0.03] transition-colors text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:rounded-lg"
      >
        <div className={`size-9 rounded-md flex items-center justify-center text-sm font-bold flex-shrink-0 tabular-nums ${badgeTone}`}>
          {qs == null ? '—' : qs.toFixed(1)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-white truncate inline-flex items-center gap-2">
            {call.prospect_name || call.call_title || 'Untitled call'}
            {graded && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 bg-emerald-900/30 text-emerald-300 border border-emerald-700/30 rounded inline-flex items-center gap-1">
                <CheckCircle2 size={9}/> Graded{gradeScore != null && <> · {gradeScore}/150</>}
              </span>
            )}
          </div>
          <div className="text-[11px] text-white/40 mt-0.5 inline-flex items-center gap-x-3 gap-y-0.5 flex-wrap">
            <span className="text-white/60 font-medium">{profile?.full_name ?? call.closer_email}</span>
            <span>{fmtCallDate(call.call_date)}</span>
            {call.duration_min != null && (
              <span className="inline-flex items-center gap-1">
                <Clock size={9} className="text-white/30"/> {call.duration_min} min
              </span>
            )}
            {call.offer && <span>{call.offer}</span>}
            <span className="text-white/30 uppercase text-[9px] tracking-wider">{call.source}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {call.recording_url && (
            <a
              href={call.recording_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-[11px] inline-flex items-center gap-1 px-2 py-1 border border-white/[0.08] hover:bg-white/[0.04] rounded text-white/60 hover:text-white"
            >
              <ExternalLink size={10}/> Recording
            </a>
          )}
          {coachingHref && !graded && (
            <Link
              href={coachingHref}
              onClick={(e) => e.stopPropagation()}
              className="text-[11px] inline-flex items-center gap-1 px-2.5 py-1 bg-orange-700 hover:bg-orange-600 rounded font-semibold text-white"
            >
              <GraduationCap size={11}/> Grade this call
            </Link>
          )}
          {coachingHref && graded && (
            <Link
              href={coachingHref}
              onClick={(e) => e.stopPropagation()}
              className="text-[11px] inline-flex items-center gap-1 px-2.5 py-1 bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] rounded font-medium text-white/70"
            >
              <Pencil size={10}/> Edit grade
            </Link>
          )}
          <div className="text-white/30">
            {expanded ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}
          </div>
        </div>
      </div>

      {expanded && (
        <div className="px-5 pb-4 pt-1 bg-black/30 space-y-2.5">
          {call.qual_summary && (
            <CallField label="Summary" tone="neutral">{call.qual_summary}</CallField>
          )}
          {call.motivation_to_show && (
            <CallField label="Why they came" tone="emerald">{call.motivation_to_show}</CallField>
          )}
          {call.pain_points && call.pain_points.length > 0 && (
            <CallField label="Pain points" tone="rose"><CallBulletList items={call.pain_points} /></CallField>
          )}
          {call.desires_goals && call.desires_goals.length > 0 && (
            <CallField label="Desires / goals" tone="cyan"><CallBulletList items={call.desires_goals} /></CallField>
          )}
          {call.objections && call.objections.length > 0 && (
            <CallField label="Objections" tone="amber"><CallBulletList items={call.objections} /></CallField>
          )}
          {call.buying_questions && call.buying_questions.length > 0 && (
            <CallField label="Buying questions" tone="violet"><CallBulletList items={call.buying_questions} /></CallField>
          )}
          {call.why_didnt_close && (
            <CallField label="Why they didn't close" tone="rose">{call.why_didnt_close}</CallField>
          )}
          {!call.qual_summary && !call.motivation_to_show && (!call.pain_points || call.pain_points.length === 0) && (
            <div className="text-[11px] text-white/30 italic">
              No AI extraction yet for this call. The qual-scoring pipeline is paused (cost control).
            </div>
          )}
          {call.transcript_url && (
            <a
              href={call.transcript_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-blue-300 hover:text-blue-200"
            >
              <FileText size={10}/> Open transcript
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function CallField({
  label, tone = 'neutral', children,
}: {
  label: string;
  tone?: 'neutral' | 'emerald' | 'rose' | 'amber' | 'cyan' | 'violet';
  children: React.ReactNode;
}) {
  const accent = {
    neutral: 'text-white/40',
    emerald: 'text-emerald-300',
    rose:    'text-rose-300',
    amber:   'text-amber-300',
    cyan:    'text-cyan-300',
    violet:  'text-violet-300',
  }[tone];
  return (
    <div>
      <div className={`text-[10px] uppercase tracking-wider font-bold ${accent}`}>{label}</div>
      <div className="text-xs text-white/75 mt-0.5 leading-relaxed">{children}</div>
    </div>
  );
}

function CallBulletList({ items }: { items: unknown }) {
  // Belt-and-suspenders: API normalises via coerceListShape, but if
  // anything ever slips through as a JSON-encoded string (the original
  // crash source) this still renders cleanly instead of dying on .map.
  const list: string[] = Array.isArray(items)
    ? items.filter((x): x is string => typeof x === 'string')
    : typeof items === 'string'
      ? (() => {
          try {
            const p = JSON.parse(items);
            if (Array.isArray(p)) return p.filter((x): x is string => typeof x === 'string');
          } catch { /* fall through */ }
          return [items];
        })()
      : [];
  if (list.length === 0) return null;
  return (
    <ul className="space-y-0.5 list-disc list-inside marker:text-white/30">
      {list.slice(0, 6).map((it, i) => <li key={i}>{it}</li>)}
    </ul>
  );
}
