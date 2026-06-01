// Monday Weekly Reflection page — Pat's Monday-morning team review.
//
// Layout, top to bottom:
//   1. Header — last-week range + team-level "Did we hit?" summary
//   2. Team totals strip — Cash / Shown / Closed actual vs target
//   3. Per-closer rows — last-week actuals vs targets, action items, link
//      to their full profile, and a peek at this week's plan
//
// Pat 2026-05-14 Phase 7: this is the spine of the Monday call. Per-
// closer rows are sortable by cash so the team sees the leaderboard at
// a glance.

'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Loader2, ArrowRight, Calendar, Trophy, AlertTriangle, GraduationCap, Target,
} from 'lucide-react';

interface CloserBlock {
  closer_email: string;
  cash_collected_actual: number;
  calls_booked_actual: number;
  calls_shown_actual: number;
  calls_closed_actual: number;
  cash_collected_target: number | null;
  calls_shown_target: number | null;
  calls_closed_target: number | null;
  open_action_items: number;
  overdue_action_items: number;
  this_week_cash_target: number | null;
  this_week_shown_target: number | null;
  this_week_closed_target: number | null;
}

interface MondayResponse {
  last_week: { start: string; end: string };
  this_week: { start: string; end: string };
  team_totals: {
    cash_collected: number;
    calls_booked: number;
    calls_shown: number;
    calls_closed: number;
    cash_target: number;
    shown_target: number;
    closed_target: number;
    this_week_cash_target: number;
    open_action_items: number;
    overdue_action_items: number;
  };
  closers: CloserBlock[];
  schema_missing_projections: boolean;
  schema_missing_coaching: boolean;
}

const fmtUSD = (n: number) => `$${Math.round(n).toLocaleString()}`;
const fmtNum = (n: number) => n.toLocaleString();
function closerSlug(email: string): string {
  return email.toLowerCase().split('@')[0].replace(/\./g, '-');
}
function closerLabel(email: string): string {
  const local = email.split('@')[0];
  return local.split(/[.\-_]/).filter(Boolean).map(p => p[0].toUpperCase() + p.slice(1)).join(' ');
}
function fmtRange(start: string, end: string): string {
  const s = new Date(start + 'T00:00:00');
  const e = new Date(end + 'T00:00:00');
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  return `${s.toLocaleDateString('en-US', opts)} – ${e.toLocaleDateString('en-US', opts)}`;
}
function pctOf(actual: number, target: number | null): number | null {
  if (target == null || target <= 0) return null;
  return Math.round((actual / target) * 100);
}

type SortKey = 'cash' | 'shown' | 'closed' | 'hit_rate' | 'name';

export default function MondayPage() {
  const [data, setData] = useState<MondayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('cash');

  useEffect(() => {
    setLoading(true);
    setErr(null);
    fetch('/api/sales/monday')
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'load failed');
        return j as MondayResponse;
      })
      .then(setData)
      .catch(e => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }, []);

  const sortedClosers = useMemo(() => {
    if (!data) return [];
    const out = [...data.closers];
    switch (sort) {
      case 'cash':    out.sort((a, b) => b.cash_collected_actual - a.cash_collected_actual); break;
      case 'shown':   out.sort((a, b) => b.calls_shown_actual - a.calls_shown_actual); break;
      case 'closed':  out.sort((a, b) => b.calls_closed_actual - a.calls_closed_actual); break;
      case 'hit_rate':
        out.sort((a, b) => {
          const ah = pctOf(a.cash_collected_actual, a.cash_collected_target) ?? -1;
          const bh = pctOf(b.cash_collected_actual, b.cash_collected_target) ?? -1;
          return bh - ah;
        });
        break;
      case 'name': out.sort((a, b) => a.closer_email.localeCompare(b.closer_email)); break;
    }
    return out;
  }, [data, sort]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-white/40 text-sm">
        <Loader2 size={16} className="animate-spin mr-2" /> Loading Monday view…
      </div>
    );
  }
  if (err) {
    return (
      <div className="px-6 py-5 max-w-[1480px] mx-auto">
        <div className="bg-rose-900/40 border border-rose-600 rounded px-4 py-2 text-sm text-rose-100">⚠ {err}</div>
      </div>
    );
  }
  if (!data) return null;

  const cashHit = pctOf(data.team_totals.cash_collected, data.team_totals.cash_target);
  const shownHit = pctOf(data.team_totals.calls_shown, data.team_totals.shown_target);
  const closedHit = pctOf(data.team_totals.calls_closed, data.team_totals.closed_target);

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1480px] mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-white font-bold text-2xl tracking-tight inline-flex items-center gap-2">
          <Calendar size={22} className="text-orange-400" /> Monday Reflection
        </h1>
        <p className="text-sm text-white/40 mt-1">
          Last week: <span className="text-gray-200 font-semibold">{fmtRange(data.last_week.start, data.last_week.end)}</span>
          {' · '}
          Planning for: <span className="text-gray-200 font-semibold">{fmtRange(data.this_week.start, data.this_week.end)}</span>
        </p>
      </div>

      {(data.schema_missing_projections || data.schema_missing_coaching) && (
        <div className="bg-amber-900/40 border border-amber-700 rounded-lg p-3 text-xs text-amber-100 flex items-start gap-2">
          <AlertTriangle size={14} className="text-amber-400 mt-0.5 flex-shrink-0" />
          <div>
            <div className="font-semibold text-amber-200">Some data is missing</div>
            <div className="mt-0.5">
              {data.schema_missing_projections && <>Run <code className="font-mono bg-black/40 px-1 rounded">0057_closer_projections.sql</code> to populate target columns. </>}
              {data.schema_missing_coaching && <>Run <code className="font-mono bg-black/40 px-1 rounded">0058_coaching.sql</code> to populate action items.</>}
            </div>
          </div>
        </div>
      )}

      {/* Team totals strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <TeamCard label="Cash Collected" actual={fmtUSD(data.team_totals.cash_collected)} target={data.team_totals.cash_target > 0 ? `${fmtUSD(data.team_totals.cash_target)} target` : null} hit={cashHit} accent="text-emerald-300" />
        <TeamCard label="Calls Shown" actual={fmtNum(data.team_totals.calls_shown)} target={data.team_totals.shown_target > 0 ? `${data.team_totals.shown_target} target` : null} hit={shownHit} accent="text-amber-300" />
        <TeamCard label="Calls Closed" actual={fmtNum(data.team_totals.calls_closed)} target={data.team_totals.closed_target > 0 ? `${data.team_totals.closed_target} target` : null} hit={closedHit} accent="text-violet-300" />
        <TeamCard
          label="Action Items"
          actual={`${data.team_totals.open_action_items} open`}
          target={data.team_totals.overdue_action_items > 0 ? `${data.team_totals.overdue_action_items} overdue` : null}
          hit={null}
          accent={data.team_totals.overdue_action_items > 0 ? 'text-rose-300' : 'text-cyan-300'}
        />
      </div>

      {/* Sort bar */}
      <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
        <div className="text-white/40">{data.closers.length} closers</div>
        <div className="inline-flex rounded-md border border-gray-700 overflow-hidden">
          {([
            { k: 'cash',     label: 'Cash' },
            { k: 'shown',    label: 'Shows' },
            { k: 'closed',   label: 'Closes' },
            { k: 'hit_rate', label: 'Hit Rate' },
            { k: 'name',     label: 'Name' },
          ] as Array<{ k: SortKey; label: string }>).map(s => (
            <button
              key={s.k}
              onClick={() => setSort(s.k)}
              className={`px-2.5 py-1 transition-colors ${
                sort === s.k ? 'bg-orange-700/60 text-white' : 'bg-black/30 text-white/40 hover:bg-gray-800 hover:text-white'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Per-closer rows */}
      <div className="space-y-2">
        {sortedClosers.length === 0 ? (
          <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-8 text-center text-white/40">
            No closers found. Add one via <Link href="/sales/team" className="text-orange-400 hover:text-orange-300">Sales Team Profiles</Link>.
          </div>
        ) : (
          sortedClosers.map((c, idx) => <CloserRow key={c.closer_email} rank={idx + 1} block={c} sortKey={sort} />)
        )}
      </div>
    </div>
  );
}

function TeamCard({
  label, actual, target, hit, accent,
}: {
  label: string;
  actual: string;
  target: string | null;
  hit: number | null;
  accent: string;
}) {
  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4">
      <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">{label}</div>
      <div className={`text-2xl font-bold tabular-nums mt-0.5 ${accent}`}>{actual}</div>
      <div className="text-[11px] mt-1 flex items-center justify-between">
        <span className="text-white/30">{target ?? <>&nbsp;</>}</span>
        {hit != null && (
          <span className={hit >= 100 ? 'text-emerald-300 font-semibold' : hit >= 75 ? 'text-amber-300' : 'text-rose-300'}>
            {hit}%
          </span>
        )}
      </div>
    </div>
  );
}

function CloserRow({ rank, block: c, sortKey }: { rank: number; block: CloserBlock; sortKey: SortKey }) {
  const cashHit = pctOf(c.cash_collected_actual, c.cash_collected_target);
  const shownHit = pctOf(c.calls_shown_actual, c.calls_shown_target);
  const closedHit = pctOf(c.calls_closed_actual, c.calls_closed_target);
  const isLeader = rank === 1 && sortKey !== 'name';

  return (
    <Link
      href={`/sales/team/${closerSlug(c.closer_email)}`}
      className="block bg-white/[0.02] border border-white/[0.06] hover:border-orange-700/60 hover:bg-white/[0.04] transition-colors rounded-xl p-4 group"
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          {isLeader && <Trophy size={16} className="text-amber-300 flex-shrink-0" />}
          <div>
            <div className="text-white font-bold text-base">{closerLabel(c.closer_email)}</div>
            <div className="text-[10px] text-white/30 font-mono">{c.closer_email}</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] flex-wrap">
          {c.overdue_action_items > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-rose-900/40 border border-rose-700/40 rounded text-rose-200">
              <AlertTriangle size={10}/> {c.overdue_action_items} overdue
            </span>
          )}
          {c.open_action_items > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-gray-800/60 border border-gray-700 rounded text-white/70">
              <GraduationCap size={10}/> {c.open_action_items} open
            </span>
          )}
          <ArrowRight size={14} className="text-white/20 group-hover:text-orange-400" />
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-2">
        <KpiCell label="Cash" actual={fmtUSD(c.cash_collected_actual)} target={c.cash_collected_target == null ? null : fmtUSD(c.cash_collected_target)} hit={cashHit} accent="text-emerald-300"/>
        <KpiCell label="Shows" actual={fmtNum(c.calls_shown_actual)} target={c.calls_shown_target == null ? null : fmtNum(c.calls_shown_target)} hit={shownHit} accent="text-amber-300"/>
        <KpiCell label="Closes" actual={fmtNum(c.calls_closed_actual)} target={c.calls_closed_target == null ? null : fmtNum(c.calls_closed_target)} hit={closedHit} accent="text-violet-300"/>
        <ThisWeekCell block={c} />
      </div>
    </Link>
  );
}

function KpiCell({
  label, actual, target, hit, accent,
}: {
  label: string;
  actual: string;
  target: string | null;
  hit: number | null;
  accent: string;
}) {
  return (
    <div className="bg-black/30 rounded px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] uppercase tracking-wider text-white/30 font-semibold">{label}</span>
        {hit != null && (
          <span className={`text-[10px] font-bold tabular-nums ${
            hit >= 100 ? 'text-emerald-300' : hit >= 75 ? 'text-amber-300' : 'text-rose-300'
          }`}>{hit}%</span>
        )}
      </div>
      <div className={`text-base font-bold tabular-nums mt-0.5 ${accent}`}>{actual}</div>
      {target != null && (
        <div className="text-[10px] text-white/30 tabular-nums">/ {target}</div>
      )}
    </div>
  );
}

function ThisWeekCell({ block: c }: { block: CloserBlock }) {
  const hasPlan = c.this_week_cash_target != null || c.this_week_shown_target != null || c.this_week_closed_target != null;
  return (
    <div className="bg-cyan-900/20 border border-cyan-800/40 rounded px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-wider text-cyan-400 font-semibold inline-flex items-center gap-1">
        <Target size={9}/> This Week
      </div>
      {hasPlan ? (
        <div className="mt-0.5 text-[11px] text-cyan-200 tabular-nums leading-tight">
          {c.this_week_cash_target != null && <div>{fmtUSD(c.this_week_cash_target)} cash</div>}
          {c.this_week_shown_target != null && <div>{c.this_week_shown_target} shows / {c.this_week_closed_target ?? 0} closes</div>}
        </div>
      ) : (
        <div className="mt-0.5 text-[11px] text-white/30 italic">No plan set</div>
      )}
    </div>
  );
}
