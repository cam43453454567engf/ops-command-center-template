// Per-call grading view — Pat's "I want to see, for each call, a
// grading like this" ask from 2026-05-15.
//
// Layout matches the screenshot:
//   Top filter pills:   All calls / Good (B+ / A) / Needs work / Coaching
//   Outcome row:        All / Closed / Warm / Lost / Disqualified / No-show / Tech failure
//   Date range row:     All time / This month / Last 30d / Last 90d
//   Table:              Date · Rep · Prospect · Practice/Market · Score · Grade · Outcome
//   Row click:          Detail modal with phase-by-phase breakdown + links

'use client';

import { useEffect, useState } from 'react';
import {
  Loader2, AlertTriangle, ArrowRight, X as XIcon, ExternalLink, ChevronLeft, ChevronRight, ClipboardCheck,
  FileText,
} from 'lucide-react';
import CoachingCheatSheet, { type CheatSheetData } from '@/components/sales/CoachingCheatSheet';

type GradeBand = 'all' | 'good' | 'needs_work' | 'coaching';
type OutcomeFilter = 'all' | 'closed' | 'warm_pending' | 'lost' | 'disqualified' | 'no_show' | 'tech_failure';
type DateRange = 'all' | 'this_month' | 'last_30' | 'last_90';

interface CallScore {
  id: string;
  call_date: string;
  rep_email: string | null;
  rep_name: string;
  prospect_name: string | null;
  prospect_email: string | null;
  practice: string | null;
  market: string | null;
  discovery_score: number; discovery_note: string | null;
  frame_score: number;     frame_note: string | null;
  objections_score: number; objections_note: string | null;
  pricing_score: number;   pricing_note: string | null;
  close_score: number;     close_note: string | null;
  total_score: number;
  grade: string;
  outcome: string | null;
  outcome_detail: string | null;
  booking_status: string | null;
  strengths: string | null;
  critical_failures: string | null;
  summary: string | null;
  grain_recording_url: string | null;
  fathom_recording_url: string | null;
  ghl_contact_id: string | null;
  cheat_sheet_pdf_url: string | null;
  scored_at: string;
  scored_by: string;
  audit_title: string | null;
  call_duration_minutes: number | null;
  audit_data: CheatSheetData | null;
}

const OUTCOME_META: Record<string, { label: string; pill: string }> = {
  warm_pending:  { label: 'Warm / Pending',  pill: 'bg-blue-500/15 text-blue-300 border-blue-500/20' },
  closed:        { label: 'Closed',          pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/20' },
  lost:          { label: 'Lost',            pill: 'bg-rose-500/15 text-rose-300 border-rose-500/20' },
  disqualified:  { label: 'Disqualified',    pill: 'bg-white/[0.06] text-white/40 border-white/[0.08]' },
  no_show:       { label: 'No show',         pill: 'bg-amber-500/15 text-amber-300 border-amber-500/20' },
  tech_failure:  { label: 'Tech failure',    pill: 'bg-white/[0.06] text-white/40 border-white/[0.08]' },
  not_closed:    { label: 'Not closed',      pill: 'bg-rose-500/15 text-rose-300 border-rose-500/20' },
  pending:       { label: 'Pending',         pill: 'bg-amber-500/15 text-amber-300 border-amber-500/20' },
};
const BOOKING_META: Record<string, { label: string; pill: string }> = {
  booked:     { label: 'Booked',     pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/20' },
  no_booking: { label: 'No booking', pill: 'bg-rose-500/15 text-rose-300 border-rose-500/20' },
  overdue:    { label: 'Overdue',    pill: 'bg-amber-500/15 text-amber-300 border-amber-500/20' },
};
const GRADE_META: Record<string, string> = {
  'A':  'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'A-': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'B+': 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  'B':  'bg-blue-500/15 text-blue-300 border-blue-500/30',
  'C+': 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  'C':  'bg-amber-500/15 text-amber-300 border-amber-500/30',
  'D':  'bg-orange-500/15 text-orange-300 border-orange-500/30',
  'F':  'bg-rose-500/15 text-rose-300 border-rose-500/30',
};

function fmtDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso.length > 10 ? iso : iso + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
}

export function CallGradingView() {
  const [data, setData] = useState<{ rows: CallScore[]; schema_missing: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [band, setBand] = useState<GradeBand>('all');
  const [outcome, setOutcome] = useState<OutcomeFilter>('all');
  const [range, setRange] = useState<DateRange>('all');
  const [openId, setOpenId] = useState<string | null>(null);

  function dateBounds(r: DateRange): { from?: string; to?: string } {
    if (r === 'all') return {};
    const now = new Date();
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    if (r === 'this_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: iso(start), to: iso(now) };
    }
    if (r === 'last_30') {
      const start = new Date(now); start.setDate(now.getDate() - 30);
      return { from: iso(start), to: iso(now) };
    }
    if (r === 'last_90') {
      const start = new Date(now); start.setDate(now.getDate() - 90);
      return { from: iso(start), to: iso(now) };
    }
    return {};
  }

  function load() {
    setLoading(true);
    setErr(null);
    const sp = new URLSearchParams();
    if (band !== 'all') sp.set('band', band);
    if (outcome !== 'all') sp.set('outcome', outcome);
    const { from, to } = dateBounds(range);
    if (from) sp.set('from', from);
    if (to) sp.set('to', to);
    fetch(`/api/sales/calls?${sp.toString()}`)
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'load failed');
        return j;
      })
      .then(setData)
      .catch(e => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [band, outcome, range]);

  const rows = data?.rows ?? [];
  const openIdx = openId ? rows.findIndex(r => r.id === openId) : -1;
  const open = openIdx >= 0 ? rows[openIdx] : null;
  const prev = openIdx > 0 ? rows[openIdx - 1] : null;
  const next = openIdx >= 0 && openIdx < rows.length - 1 ? rows[openIdx + 1] : null;

  // Keyboard nav for the modal (←/→ navigate, Esc closes)
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenId(null);
      if (e.key === 'ArrowLeft' && prev) setOpenId(prev.id);
      if (e.key === 'ArrowRight' && next) setOpenId(next.id);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, prev, next]);

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1400px] mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white inline-flex items-center gap-3">
            <ClipboardCheck size={22} className="text-blue-400" /> Call Grading
          </h1>
          <p className="text-sm text-white/40 mt-1">
            AI-graded scorecard for every sales call. Click a row to see the phase-by-phase breakdown.
          </p>
        </div>
      </div>

      {data?.schema_missing && (
        <div className="bg-amber-900/40 border border-amber-700 rounded-lg p-3 text-xs text-amber-100 flex items-start gap-2">
          <AlertTriangle size={14} className="text-amber-400 mt-0.5 flex-shrink-0" />
          <div>
            <div className="font-semibold text-amber-200">Call-grading table not set up yet</div>
            <div className="mt-0.5">Apply <code className="font-mono bg-black/40 px-1 rounded">supabase/migrations/0064_call_scores.sql</code> to enable.</div>
          </div>
        </div>
      )}

      {/* Filter row 1 — grade band */}
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-3 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          {([
            { k: 'all',         label: 'All calls' },
            { k: 'good',        label: 'Good (B+ / A)' },
            { k: 'needs_work',  label: 'Needs work' },
            { k: 'coaching',    label: 'Coaching' },
          ] as Array<{ k: GradeBand; label: string }>).map(p => (
            <button key={p.k} onClick={() => setBand(p.k)}
              className={`px-3 py-1.5 rounded-md text-sm font-semibold transition-colors ${
                band === p.k
                  ? 'bg-blue-600 text-white'
                  : 'bg-white/[0.03] text-white/40 hover:bg-white/[0.06] hover:text-white'
              }`}>
              {p.label}
            </button>
          ))}
          <span className="ml-auto text-xs text-white/40">{rows.length} call{rows.length === 1 ? '' : 's'}</span>
        </div>

        {/* Filter row 2 — outcome */}
        <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-white/[0.06]">
          <span className="text-[10px] uppercase tracking-wider text-white/30 font-semibold">Outcome</span>
          {([
            { k: 'all',           label: 'All' },
            { k: 'closed',        label: 'Closed' },
            { k: 'warm_pending',  label: 'Warm' },
            { k: 'lost',          label: 'Lost' },
            { k: 'disqualified',  label: 'Disqualified' },
            { k: 'no_show',       label: 'No-show' },
            { k: 'tech_failure',  label: 'Tech failure' },
          ] as Array<{ k: OutcomeFilter; label: string }>).map(p => (
            <button key={p.k} onClick={() => setOutcome(p.k)}
              className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                outcome === p.k
                  ? 'bg-blue-600/15 text-blue-300'
                  : 'text-white/40 hover:bg-white/[0.04] hover:text-white'
              }`}>
              {p.label}
            </button>
          ))}
          <span className="text-[10px] uppercase tracking-wider text-white/30 font-semibold ml-auto">Range</span>
          {([
            { k: 'all',         label: 'All time' },
            { k: 'this_month',  label: 'This month' },
            { k: 'last_30',     label: 'Last 30d' },
            { k: 'last_90',     label: 'Last 90d' },
          ] as Array<{ k: DateRange; label: string }>).map(p => (
            <button key={p.k} onClick={() => setRange(p.k)}
              className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                range === p.k
                  ? 'bg-blue-600 text-white'
                  : 'text-white/40 hover:bg-white/[0.04] hover:text-white'
              }`}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl overflow-hidden">
        {loading && !data ? (
          <div className="flex items-center justify-center py-12 text-white/40 text-sm">
            <Loader2 size={14} className="animate-spin mr-2" /> Loading…
          </div>
        ) : err ? (
          <div className="px-5 py-6 text-sm text-rose-300">⚠ {err}</div>
        ) : rows.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <ClipboardCheck size={28} className="text-white/20 mx-auto mb-3" />
            <div className="text-white font-semibold mb-1">No graded calls in this window</div>
            <div className="text-sm text-white/40 max-w-md mx-auto">
              {data?.schema_missing
                ? 'Run migration 0064 in Supabase, then post a graded call via POST /api/sales/calls.'
                : 'Adjust the filters above, or POST to /api/sales/calls to add a graded call.'}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] bg-white/[0.01]">
                  <th className="text-left px-5 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Date</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Rep</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Prospect</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Practice / Market</th>
                  <th className="text-center px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Score</th>
                  <th className="text-center px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Grade</th>
                  <th className="text-left px-4 py-3 text-[10px] font-semibold uppercase tracking-wider text-white/30">Outcome</th>
                  <th className="text-right px-5 py-3 w-12"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}
                    onClick={() => setOpenId(r.id)}
                    className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors cursor-pointer">
                    <td className="px-5 py-3.5 text-white/60 tabular-nums whitespace-nowrap">{fmtDate(r.call_date)}</td>
                    <td className="px-4 py-3.5 text-white font-medium">{r.rep_name}</td>
                    <td className="px-4 py-3.5 text-white font-medium">{r.prospect_name ?? '—'}</td>
                    <td className="px-4 py-3.5 text-white/60">
                      {r.practice && r.market ? `${r.practice} · ${r.market}` :
                       r.practice ?? r.market ?? '—'}
                    </td>
                    <td className="px-4 py-3.5 text-center text-white font-bold tabular-nums">{r.total_score}</td>
                    <td className="px-4 py-3.5 text-center">
                      <span className={`inline-flex items-center justify-center w-8 h-7 rounded-full text-xs font-bold border ${GRADE_META[r.grade] ?? 'bg-white/[0.06] text-white/40 border-white/[0.08]'}`}>
                        {r.grade}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {r.outcome && (
                          <span className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                            OUTCOME_META[r.outcome]?.pill ?? 'bg-white/[0.06] text-white/40 border-white/[0.08]'
                          }`}>
                            {OUTCOME_META[r.outcome]?.label ?? r.outcome}
                          </span>
                        )}
                        {r.booking_status && (
                          <span className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                            BOOKING_META[r.booking_status]?.pill ?? 'bg-white/[0.06] text-white/40 border-white/[0.08]'
                          }`}>
                            {BOOKING_META[r.booking_status]?.label ?? r.booking_status}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right text-white/30">
                      <ArrowRight size={14}/>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {open && (
        <CallDetailModal
          row={open}
          prevRow={prev}
          nextRow={next}
          onClose={() => setOpenId(null)}
          onPrev={() => prev && setOpenId(prev.id)}
          onNext={() => next && setOpenId(next.id)}
        />
      )}
    </div>
  );
}

/* ─── Detail modal ───────────────────────────────────────────────── */

const PHASES_RENDER = [
  { key: 'discovery',  label: 'Discovery',  max: 20, scoreKey: 'discovery_score',  noteKey: 'discovery_note' },
  { key: 'frame',      label: 'Frame',      max: 20, scoreKey: 'frame_score',      noteKey: 'frame_note' },
  { key: 'objections', label: 'Objections', max: 30, scoreKey: 'objections_score', noteKey: 'objections_note' },
  { key: 'pricing',    label: 'Pricing',    max: 15, scoreKey: 'pricing_score',    noteKey: 'pricing_note' },
  { key: 'close',      label: 'Close',      max: 15, scoreKey: 'close_score',      noteKey: 'close_note' },
] as const;

function CallDetailModal({
  row, prevRow, nextRow, onClose, onPrev, onNext,
}: {
  row: CallScore;
  prevRow: CallScore | null;
  nextRow: CallScore | null;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const [showCheatSheet, setShowCheatSheet] = useState(false);
  const audit = (row.audit_data ?? {}) as CheatSheetData;
  const hasCheatSheet = !!(
    audit.objection_handling?.length
    || audit.weak_vs_strong?.length
    || audit.banned_phrases?.length
    || audit.key_moments?.length
    || audit.buying_signals?.length
    || audit.deal_risk
    || audit.coaching_note
  );
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="bg-[#0f1117] border border-white/[0.06] rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Sticky header */}
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-start justify-between sticky top-0 bg-[#0f1117] z-10">
          <div>
            <div className="text-[10px] text-white/40 uppercase tracking-wider">
              {fmtDate(row.call_date)} · {row.rep_name}
            </div>
            <h2 className="text-white font-bold text-xl mt-0.5">{row.prospect_name ?? 'Unknown prospect'}</h2>
            <div className="text-sm text-white/40 mt-0.5">
              {row.practice && row.market ? `${row.practice} · ${row.market}` : row.practice ?? row.market ?? ''}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={onPrev} disabled={!prevRow} className="text-white/40 hover:text-white p-1 disabled:opacity-20">
              <ChevronLeft size={18}/>
            </button>
            <button onClick={onNext} disabled={!nextRow} className="text-white/40 hover:text-white p-1 disabled:opacity-20">
              <ChevronRight size={18}/>
            </button>
            <button onClick={onClose} className="text-white/40 hover:text-white p-1 ml-1"><XIcon size={18}/></button>
          </div>
        </div>

        <div className="px-5 py-4 space-y-5">
          {/* Score / Grade / Outcome top strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-white/[0.02] border border-white/[0.06] rounded-lg p-3 text-center">
              <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Score</div>
              <div className="text-3xl font-bold text-white tabular-nums mt-1">{row.total_score}</div>
            </div>
            <div className="bg-white/[0.02] border border-white/[0.06] rounded-lg p-3 text-center">
              <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Grade</div>
              <div className="mt-1">
                <span className={`inline-flex items-center justify-center w-10 h-10 rounded-full text-base font-bold border ${GRADE_META[row.grade] ?? 'bg-white/[0.06] text-white/40 border-white/[0.08]'}`}>
                  {row.grade}
                </span>
              </div>
            </div>
            <div className="bg-white/[0.02] border border-white/[0.06] rounded-lg p-3 text-center">
              <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Outcome</div>
              <div className="mt-1 inline-flex items-center gap-1.5 flex-wrap justify-center">
                {row.outcome && (
                  <span className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border ${OUTCOME_META[row.outcome]?.pill ?? 'bg-white/[0.06] text-white/40 border-white/[0.08]'}`}>
                    {OUTCOME_META[row.outcome]?.label ?? row.outcome}
                  </span>
                )}
              </div>
            </div>
          </div>

          {row.outcome_detail && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold mb-1">Outcome Detail</div>
              <div className="text-sm text-white">{row.outcome_detail}</div>
            </div>
          )}

          {/* Phase-by-phase */}
          <div>
            <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold mb-2">Phase-by-Phase Performance</div>
            <div className="space-y-1">
              {PHASES_RENDER.map(p => {
                const score = (row as unknown as Record<string, number>)[p.scoreKey] ?? 0;
                const note  = (row as unknown as Record<string, string | null>)[p.noteKey];
                const pct = (score / p.max) * 100;
                const colour = pct >= 85 ? 'text-emerald-400'
                             : pct >= 70 ? 'text-blue-400'
                             : pct >= 50 ? 'text-amber-400' : 'text-rose-400';
                const dot = pct >= 85 ? 'bg-emerald-400'
                          : pct >= 70 ? 'bg-blue-400'
                          : pct >= 50 ? 'bg-amber-400' : 'bg-rose-400';
                return (
                  <div key={p.key} className="flex items-center gap-3 py-2 border-b border-dashed border-white/[0.04] last:border-0">
                    <span className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${dot}`}/>
                    <span className="text-sm font-semibold text-white w-28 flex-shrink-0">{p.label}</span>
                    <span className="text-sm text-white/40 flex-1 truncate">{note ?? '—'}</span>
                    <span className={`text-sm font-bold tabular-nums ${colour}`}>{score}/{p.max}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {row.strengths && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-emerald-400 font-bold mb-1">Strengths</div>
              <div className="text-sm text-white/80 bg-emerald-900/10 border border-emerald-700/30 rounded-lg p-3">{row.strengths}</div>
            </div>
          )}
          {row.critical_failures && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-rose-400 font-bold mb-1">Critical Failures</div>
              <div className="text-sm text-white/80 bg-rose-900/10 border border-rose-700/30 rounded-lg p-3">{row.critical_failures}</div>
            </div>
          )}
          {row.summary && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-white/40 font-bold mb-1">Summary</div>
              <div className="text-sm text-white/80">{row.summary}</div>
            </div>
          )}
        </div>

        {/* Action footer — Grain / Fathom / GHL / Cheat sheet links */}
        <div className="px-5 py-3 border-t border-white/[0.06] flex items-center justify-between gap-2 sticky bottom-0 bg-[#0f1117] flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {hasCheatSheet && (
              <button
                onClick={() => setShowCheatSheet(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 rounded text-xs font-semibold text-white"
              >
                <FileText size={11}/> Open coaching cheat-sheet
              </button>
            )}
            {row.cheat_sheet_pdf_url && (
              <a href={row.cheat_sheet_pdf_url} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/[0.08] hover:border-white/20 hover:bg-white/[0.04] rounded text-xs font-semibold text-white/70 hover:text-white">
                Open cheat-sheet PDF <ExternalLink size={11}/>
              </a>
            )}
            {row.grain_recording_url && (
              <a href={row.grain_recording_url} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/[0.08] hover:border-white/20 hover:bg-white/[0.04] rounded text-xs font-semibold text-white/70 hover:text-white">
                Watch Grain recording <ExternalLink size={11}/>
              </a>
            )}
            {row.fathom_recording_url && (
              <a href={row.fathom_recording_url} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/[0.08] hover:border-white/20 hover:bg-white/[0.04] rounded text-xs font-semibold text-white/70 hover:text-white">
                Watch Fathom recording <ExternalLink size={11}/>
              </a>
            )}
            {row.ghl_contact_id && (
              <a href={`https://app.gohighlevel.com/v2/location/YOUR_GHL_LOCATION_ID/contacts/detail/${row.ghl_contact_id}`} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/[0.08] hover:border-white/20 hover:bg-white/[0.04] rounded text-xs font-semibold text-white/70 hover:text-white">
                Open in GHL <ExternalLink size={11}/>
              </a>
            )}
          </div>
          <div className="text-[10px] text-white/30">
            ← → navigate · Esc to close
          </div>
        </div>
      </div>

      {/* Cheat-sheet sub-modal — opens over the call detail. White
          surface for print readability; covers the call detail entirely
          to avoid stacked-modal awkwardness. */}
      {showCheatSheet && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-start justify-center p-4 overflow-y-auto print:bg-white print:p-0">
          <div className="max-w-4xl w-full my-8 print:my-0 print:max-w-none">
            <CoachingCheatSheet
              data={audit}
              date={row.call_date}
              durationMin={row.call_duration_minutes}
              title={row.audit_title ?? `${row.prospect_name ?? 'Unknown prospect'} — call review`}
              fathomUrl={row.fathom_recording_url}
              grainUrl={row.grain_recording_url}
              onClose={() => setShowCheatSheet(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
