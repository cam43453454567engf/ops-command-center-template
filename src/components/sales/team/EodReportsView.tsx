// EOD Reports tab on /sales/team — every rep's daily Slack EOD in one
// scrollable feed. Date-range buttons + person dropdown filter.
//
// Pat 2026-05-18: needed a single place to read every rep's
// self-reported numbers AND the qualitative roll-up (energy / biology /
// focus + breakdown of calls taken). The raw Slack message is shown
// verbatim on expand so nothing the rep typed gets dropped.

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2, Calendar, ChevronDown, ChevronUp, FileText, Filter, RefreshCw, AlertCircle,
} from 'lucide-react';

interface MissedEod {
  date: string;
  expected_name: string;
  email: string;
  role: 'closer' | 'setter' | 'unknown';
  day_of_week: number;
}

interface EodReport {
  id: string;
  date: string;
  closer_name: string;
  calls_booked: number | null;
  calls_shown: number | null;
  calls_closed: number | null;
  no_shows: number | null;
  calls_cancelled: number | null;
  cash_collected: number | null;
  contracted_revenue: number | null;
  revenue_generated: number | null;
  offers_given: number | null;
  new_calls: number | null;
  follow_up_calls: number | null;
  show_rate: number | null;
  close_rate: number | null;
  cancellation_rate: number | null;
  feedback: string | null;
  raw_message: string | null;
  slack_ts: string | null;
}

interface ApiResponse {
  reports: EodReport[];
  days: number;
  range: { start: string; end: string };
  closers: string[];
  missed: MissedEod[];
}

const RANGES = [
  { label: 'Last 7d',   days: 7 },
  { label: 'Last 30d',  days: 30 },
  { label: 'Last 90d',  days: 90 },
  { label: 'All-time',  days: 3650 },
];

const fmtUSD = (n: number) => `$${Math.round(n).toLocaleString()}`;
const fmtNum = (n: number) => n.toLocaleString();

/**
 * Show + close + cancel rates computed at display time from raw counts.
 *
 * Pat 2026-05-18: the stored t05_eod_reports.show_rate column was being
 * populated upstream using `shown / (shown + no_shows)` (cancels excluded)
 * but with bad inputs — it was returning 100% for days with cancels. We
 * recompute from raw counts here using the canonical formula across the
 * dashboard, so the EOD tab agrees with the Closer Profile + team cards.
 *
 *   show rate  = shown / (shown + no_shows)         — cancels excluded
 *   close rate = closed / shown
 *   cancel rate = cancelled / (shown + no_shows + cancelled)
 *
 * Returns null when there's no denominator (rep had zero relevant calls).
 */
function computeShowRate(r: { calls_shown: number | null; no_shows: number | null }): number | null {
  const shown = r.calls_shown ?? 0;
  const noShows = r.no_shows ?? 0;
  const denom = shown + noShows;
  return denom > 0 ? (shown / denom) * 100 : null;
}
function computeCloseRate(r: { calls_shown: number | null; calls_closed: number | null }): number | null {
  const shown = r.calls_shown ?? 0;
  const closed = r.calls_closed ?? 0;
  return shown > 0 ? (closed / shown) * 100 : null;
}
/** Cancel rate = cancelled / total booked. Pat 2026-05-18: denominator
 *  is total booked, NOT (shown + no_shows + cancelled). Matches what the
 *  closer-stats + team-overview APIs already compute. Null when nothing
 *  was booked. */
function computeCancelRate(r: { calls_booked: number | null; calls_cancelled: number | null }): number | null {
  const booked = r.calls_booked ?? 0;
  const cancelled = r.calls_cancelled ?? 0;
  return booked > 0 ? (cancelled / booked) * 100 : null;
}

function fmtDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function initials(name: string): string {
  return (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function EodReportsView() {
  const [days, setDays] = useState<number>(30);
  const [closerFilter, setCloserFilter] = useState<string>('');
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [err, setErr] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setErr(null);
    const u = new URL('/api/sales/eod-reports', window.location.origin);
    u.searchParams.set('days', String(days));
    if (closerFilter) u.searchParams.set('closer', closerFilter);
    fetch(u.pathname + u.search)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? 'load failed');
        return j as ApiResponse;
      })
      .then(setData)
      .catch((e) => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }, [days, closerFilter]);

  useEffect(() => { load(); }, [load]);

  // Group reports + missed entries by date so each day's batch (and any
  // missed Mon-Fri EODs for that day) shows under one header.
  type DayBucket = { date: string; reports: EodReport[]; missed: MissedEod[] };
  const grouped = useMemo<DayBucket[]>(() => {
    if (!data) return [];
    const map = new Map<string, DayBucket>();
    function bucket(date: string): DayBucket {
      let b = map.get(date);
      if (!b) {
        b = { date, reports: [], missed: [] };
        map.set(date, b);
      }
      return b;
    }
    for (const r of data.reports) bucket(r.date).reports.push(r);
    for (const m of data.missed ?? []) bucket(m.date).missed.push(m);
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [data]);

  // Total Mon-Fri misses across the window — drives the top-of-page badge.
  const totalMissed = data?.missed?.length ?? 0;

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-5">
      {/* Page header + summary */}
      <div className="mb-4 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-white font-bold text-xl tracking-tight inline-flex items-center gap-2">
            <FileText size={18} className="text-blue-400" /> EOD Reports
          </h1>
          <p className="text-xs text-white/40 mt-1">
            Every team member&apos;s daily Slack EOD, newest first. Expand a row to read the rep&apos;s full message
            (energy / biology / focus scores + call breakdown + roll-up notes).
          </p>
        </div>
        {/* Submit-EOD links — Tally forms. Pat 2026-05-19: reps can
            file an EOD without going to Slack from here. Three forms
            because role-specific fields. */}
        <SubmitEodMenu />
      </div>

      {/* Filter bar */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="inline-flex rounded-md border border-gray-700 overflow-hidden">
          {RANGES.map((r) => (
            <button
              key={r.days}
              type="button"
              onClick={() => setDays(r.days)}
              className={`px-3 py-1.5 text-xs transition-colors ${
                days === r.days
                  ? 'bg-blue-600/20 text-blue-300'
                  : 'bg-black/30 text-white/40 hover:bg-gray-800 hover:text-white'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center gap-1.5">
          <Filter size={12} className="text-white/40" />
          <select
            value={closerFilter}
            onChange={(e) => setCloserFilter(e.target.value)}
            className="bg-black/30 border border-gray-700 rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500 min-w-[180px]"
          >
            <option value="">All team members</option>
            {(data?.closers ?? []).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 text-xs text-white/40 hover:text-white px-2 py-1.5 disabled:opacity-50"
        >
          <RefreshCw size={11} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>

        {totalMissed > 0 && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] bg-rose-900/30 text-rose-200 border border-rose-800/50 font-medium">
            <AlertCircle size={11} /> {totalMissed} missed Mon-Fri EOD{totalMissed === 1 ? '' : 's'}
          </div>
        )}

        <div className="text-xs text-white/40 ml-auto">
          {data?.reports.length ?? 0}{' '}
          {(data?.reports.length ?? 0) === 1 ? 'report' : 'reports'}
        </div>
      </div>

      {err && (
        <div className="bg-rose-900/40 border border-rose-600 rounded px-3 py-2 text-sm text-rose-100 mb-3">
          ⚠ {err}
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center py-12 text-white/40 text-sm">
          <Loader2 size={14} className="animate-spin mr-2" /> Loading reports…
        </div>
      ) : grouped.length === 0 ? (
        <div className="text-center py-12 text-white/40 text-sm">
          No EOD reports in this range
          {closerFilter ? <> for <span className="text-white/70">{closerFilter}</span></> : null}.
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map(({ date, reports: list, missed }) => {
            // Day totals for the date header
            const dayCash = list.reduce((s, r) => s + (r.cash_collected ?? 0), 0);
            const dayClosed = list.reduce((s, r) => s + (r.calls_closed ?? 0), 0);
            const dayShown = list.reduce((s, r) => s + (r.calls_shown ?? 0), 0);
            const dayBooked = list.reduce((s, r) => s + (r.calls_booked ?? 0), 0);
            const dayCancelled = list.reduce((s, r) => s + (r.calls_cancelled ?? 0), 0);
            const dayCancelRate = dayBooked > 0 ? Math.round((dayCancelled / dayBooked) * 100) : null;
            return (
              <div key={date}>
                <div className="text-[11px] uppercase tracking-wider text-white/40 font-semibold mb-2 flex items-center gap-2 flex-wrap">
                  <Calendar size={11} className="text-white/30" />
                  <span className="text-white/70">{fmtDate(date)}</span>
                  <span className="text-white/20">
                    · {list.length} {list.length === 1 ? 'report' : 'reports'}
                  </span>
                  {missed.length > 0 && (
                    <span className="text-rose-300 font-medium">
                      · {missed.length} missed
                    </span>
                  )}
                  <span className="text-white/20">
                    · {dayShown} shown · {dayClosed} closed · {fmtUSD(dayCash)} cash
                    {dayCancelRate != null && (
                      <> · <span className={dayCancelRate >= 30 ? 'text-red-400' : 'text-white/30'}>
                        {dayCancelRate}% cancel
                      </span></>
                    )}
                  </span>
                </div>
                <div className="space-y-2">
                  {list.map((r) => (
                    <ReportRow
                      key={r.id}
                      r={r}
                      expanded={expandedId === r.id}
                      onToggle={() =>
                        setExpandedId(expandedId === r.id ? null : r.id)
                      }
                    />
                  ))}
                  {missed.map((m) => (
                    <MissedRow key={`${m.date}-${m.email}`} m={m} />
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

function ReportRow({
  r, expanded, onToggle,
}: {
  r: EodReport;
  expanded: boolean;
  onToggle: () => void;
}) {
  const hasRaw = !!r.raw_message?.trim();
  const hasCash = (r.cash_collected ?? 0) > 0;

  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-lg overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/[0.03] transition-colors text-left"
      >
        <div className="size-9 rounded-full bg-blue-600/20 text-blue-300 flex items-center justify-center text-xs font-bold flex-shrink-0">
          {initials(r.closer_name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-white">{r.closer_name}</div>
          <div className="text-[11px] text-white/40 mt-0.5 flex items-center gap-x-3 gap-y-0.5 flex-wrap">
            <span>
              Booked: <span className="text-white/70 tabular-nums">{fmtNum(r.calls_booked ?? 0)}</span>
            </span>
            <span>
              Shown: <span className="text-white/70 tabular-nums">{fmtNum(r.calls_shown ?? 0)}</span>
            </span>
            {(r.no_shows ?? 0) > 0 && (
              <span>
                No-shows: <span className="text-white/70 tabular-nums">{fmtNum(r.no_shows ?? 0)}</span>
              </span>
            )}
            <span>
              Closed: <span className={`tabular-nums font-medium ${(r.calls_closed ?? 0) > 0 ? 'text-emerald-300' : 'text-white/40'}`}>
                {fmtNum(r.calls_closed ?? 0)}
              </span>
            </span>
            <span>
              Cash: <span className={`tabular-nums font-medium ${hasCash ? 'text-emerald-300' : 'text-white/40'}`}>
                {fmtUSD(r.cash_collected ?? 0)}
              </span>
            </span>
            {(r.contracted_revenue ?? 0) > 0 && (
              <span>
                Contracted: <span className="text-cyan-300 tabular-nums">{fmtUSD(r.contracted_revenue ?? 0)}</span>
              </span>
            )}
            {(() => {
              // Compute from raw counts — see computeShowRate comment for why.
              const sr = computeShowRate(r);
              const cr = computeCloseRate(r);
              const xr = computeCancelRate(r);
              return (
                <>
                  {sr != null && (
                    <span>
                      Show: <span className="text-white/70 tabular-nums">{Math.round(sr)}%</span>
                    </span>
                  )}
                  {cr != null && (
                    <span>
                      Close: <span className="text-white/70 tabular-nums">{Math.round(cr)}%</span>
                    </span>
                  )}
                  {xr != null && (
                    <span>
                      Cancel: <span className={`tabular-nums ${xr >= 30 ? 'text-red-400 font-medium' : 'text-white/70'}`}>
                        {Math.round(xr)}%
                      </span>
                    </span>
                  )}
                </>
              );
            })()}
          </div>
        </div>
        {hasRaw && (
          <div className="text-white/30 flex-shrink-0">
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </div>
        )}
      </button>
      {expanded && hasRaw && (
        <div className="border-t border-white/[0.06] px-4 py-3 bg-black/30">
          <div className="text-[10px] uppercase tracking-wider text-white/30 font-semibold mb-2 inline-flex items-center gap-1.5">
            <FileText size={11} /> Original Slack EOD message
          </div>
          <pre className="text-[12px] text-white/70 whitespace-pre-wrap font-mono leading-relaxed">{r.raw_message}</pre>
        </div>
      )}
    </div>
  );
}

/**
 * Render a "MISSED" placeholder for a team member who didn't submit an
 * EOD on a Mon-Fri date. Visually dimmed + rose-accented so it reads as
 * a problem alongside the green/white submitted rows.
 */
function MissedRow({ m }: { m: MissedEod }) {
  return (
    <div className="bg-rose-950/20 border border-rose-900/40 rounded-lg overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="size-9 rounded-full bg-rose-900/30 text-rose-300 flex items-center justify-center text-xs font-bold flex-shrink-0">
          {initials(m.expected_name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-white/80">{m.expected_name}</div>
          <div className="text-[11px] text-rose-300/80 mt-0.5 inline-flex items-center gap-1">
            <AlertCircle size={11} />
            <span className="font-semibold tracking-wide">MISSED</span>
            <span className="text-white/30">· no EOD submitted to Slack</span>
          </div>
        </div>
        <div className="text-[10px] uppercase tracking-wider text-rose-300/60 font-semibold flex-shrink-0">
          {m.role}
        </div>
      </div>
    </div>
  );
}

// ─── Submit EOD menu ────────────────────────────────────────────────────
//
// Pat 2026-05-19: reps can file their EOD straight from the dashboard
// instead of opening Slack first. Three Tally forms keyed by role.
// Provided URLs:
//   Sales Rep EOD     https://tally.so/r/5BeYeb
//   Phone Setter EOD  https://tally.so/r/dW8o8N
//   DM Setter EOD     https://tally.so/r/Y5JbJ0
//
// Renders as a single "Submit EOD" button that opens a popover with the
// three options. New-tab opens so the dashboard state isn't lost.

const EOD_FORMS = [
  { label: 'Sales Rep EOD',    href: 'https://tally.so/r/5BeYeb', sub: 'Closer end-of-day' },
  { label: 'Phone Setter EOD', href: 'https://tally.so/r/dW8o8N', sub: 'Phone setter end-of-day' },
  { label: 'DM Setter EOD',    href: 'https://tally.so/r/Y5JbJ0', sub: 'DM setter end-of-day' },
] as const;

function SubmitEodMenu() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-500 rounded-md text-sm font-semibold text-white shadow-lg shadow-blue-600/15 transition-colors"
      >
        <FileText size={13}/> Submit EOD
        <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`}/>
      </button>
      {open && (
        <>
          {/* Click-outside backdrop */}
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div
            className="absolute right-0 top-full mt-2 z-20 w-64 rounded-xl border border-white/[0.08] overflow-hidden shadow-2xl"
            style={{
              background: "rgba(20, 22, 27, 0.92)",
              backdropFilter: "blur(20px) saturate(160%)",
              WebkitBackdropFilter: "blur(20px) saturate(160%)",
            }}
          >
            <div className="px-3 py-2 border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-white/40 font-semibold">
              Pick your role
            </div>
            <div className="py-1">
              {EOD_FORMS.map(f => (
                <a
                  key={f.href}
                  href={f.href}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setOpen(false)}
                  className="block px-3 py-2 hover:bg-white/[0.04] transition-colors"
                >
                  <div className="text-sm font-medium text-white">{f.label}</div>
                  <div className="text-[11px] text-white/40">{f.sub}</div>
                </a>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
