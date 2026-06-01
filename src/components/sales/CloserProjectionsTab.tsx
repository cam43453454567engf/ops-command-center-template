// Projections tab — simplified 2026-05-19.
//
// Pat asked for fewer knobs. The SOP-derived model (Scheduled Calls
// × Show% × Close% × UF% × Unit Price → Blood/Stretch) was overkill —
// closers just want to commit to a units + cash number directly. The
// daily tracker now respects "today" so future days don't read "Below"
// before they've happened.
//
// UI structure (top → bottom):
//   1. Week navigator (prev / this week / future weeks)
//   2. Two big goal cards — Blood (units + cash) and Stretch (units + cash)
//      Direct numeric inputs, no math.
//   3. Daily Tracker (Mon-Sun) — actuals + pace badges:
//        • past days → ✅ Above / On Track / ⚠️ Below
//        • TODAY    → 📌 Today (neutral — day's not over)
//        • future   → — (hasn't happened)
//      Day labels are bold; emojis are native (Apple system renders).
//   4. Performance Notes textarea
//   5. Save button — works (fixes silent-fail by including credentials +
//      surfacing HTTP errors inline)
//   6. Projection History — past 4 weeks with Blood / Stretch hit emoji

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2, Save, Check, ChevronLeft, ChevronRight, AlertTriangle, Target,
  Calendar,
} from 'lucide-react';

interface DailyActual {
  date: string;
  units: number;
  cash: number;
}

interface WeekProjection {
  week_start: string;
  week_end: string;
  // Optional V2 fields kept in the wire format for back-compat — the
  // simplified UI doesn't read them anymore.
  scheduled_calls_target?: number;
  expected_show_pct?: number;
  expected_close_pct?: number;
  uf_cash_pct?: number;
  unit_price?: number;
  performance_notes?: string;
  // The four values closers actually commit to.
  blood_units: number;
  blood_cash: number;
  stretch_units: number;
  stretch_cash: number;
  // Actuals (week roll-up + per-day breakdown)
  cash_collected_actual: number;
  calls_shown_actual: number;
  calls_closed_actual: number;
  daily_actuals: DailyActual[];
  // Bookkeeping
  set_by: string | null;
  notes: string | null;
  updated_at: string | null;
}

interface ProjectionsResponse {
  closer_email: string;
  weeks: WeekProjection[];
  schema_missing: boolean;
}

interface InputDraft {
  blood_units: string;
  blood_cash: string;
  stretch_units: string;
  stretch_cash: string;
  notes: string;
}

const fmtUSD = (n: number) => `$${Math.round(n).toLocaleString()}`;
const fmtUSDk = (n: number) => {
  if (Math.abs(n) >= 1000) return `$${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `$${Math.round(n).toLocaleString()}`;
};

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fmtRange(start: string, end: string): string {
  const s = new Date(start + 'T00:00:00');
  const e = new Date(end + 'T00:00:00');
  const opt: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  return `${s.toLocaleDateString('en-US', opt)} – ${e.toLocaleDateString('en-US', opt)}`;
}
function fmtDayLabel(iso: string): { label: string; sub: string } {
  const d = new Date(iso + 'T00:00:00');
  const label = d.toLocaleDateString('en-US', { weekday: 'short' });
  const sub = d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit' });
  return { label, sub };
}
function relWeek(start: string, end: string, today: string): 'past' | 'current' | 'future' {
  if (today >= start && today <= end) return 'current';
  if (end < today) return 'past';
  return 'future';
}
function num(s: string): number {
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/** Read the freeform performance-notes string from whatever's stored in
 *  the `notes` column. For rows written by the old V2 path the column is
 *  JSON; new writes are plain text. Both render cleanly. */
function readNotes(w: WeekProjection): string {
  if (typeof w.performance_notes === 'string' && w.performance_notes !== '') return w.performance_notes;
  const raw = w.notes ?? '';
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.performance_notes === 'string') {
      return parsed.performance_notes;
    }
  } catch { /* legacy plaintext */ }
  return raw;
}

export default function CloserProjectionsTab({
  closerEmail,
  buildProjectionsUrl,
  buildPostUrl,
}: {
  closerEmail: string;
  buildProjectionsUrl?: () => string;
  buildPostUrl?: () => string;
}) {
  const [data, setData] = useState<ProjectionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, InputDraft>>({});
  const [savingWeek, setSavingWeek] = useState<string | null>(null);
  const [savedWeek, setSavedWeek] = useState<string | null>(null);
  const [activeWeekStart, setActiveWeekStart] = useState<string | null>(null);

  const today = useMemo(() => todayIso(), []);

  const load = useCallback(() => {
    const u = buildProjectionsUrl
      ? buildProjectionsUrl()
      : `/api/sales/projections?closer=${encodeURIComponent(closerEmail)}`;
    setLoading(true);
    setErr(null);
    fetch(u, { credentials: 'same-origin' })
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'load failed');
        return j as ProjectionsResponse;
      })
      .then(j => {
        setData(j);
        const next: Record<string, InputDraft> = {};
        for (const w of j.weeks) {
          next[w.week_start] = {
            blood_units:   w.blood_units   ? String(w.blood_units)   : '',
            blood_cash:    w.blood_cash    ? String(w.blood_cash)    : '',
            stretch_units: w.stretch_units ? String(w.stretch_units) : '',
            stretch_cash:  w.stretch_cash  ? String(w.stretch_cash)  : '',
            notes:         readNotes(w),
          };
        }
        setDrafts(next);
        setActiveWeekStart(prev => {
          if (prev) return prev;
          const cur = j.weeks.find(w => relWeek(w.week_start, w.week_end, today) === 'current');
          return cur?.week_start ?? j.weeks[j.weeks.length - 1]?.week_start ?? null;
        });
      })
      .catch(e => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }, [closerEmail, buildProjectionsUrl, today]);

  useEffect(() => { load(); }, [load]);

  async function saveWeek(week_start: string) {
    const d = drafts[week_start];
    if (!d) return;
    setSavingWeek(week_start);
    setErr(null);
    const url = buildPostUrl ? buildPostUrl() : '/api/sales/projections';
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          closer_email: closerEmail,
          week_start,
          // Simplified payload — just the four direct goals + notes.
          // The server still also writes the legacy cash/shown/closed
          // targets (derived from blood) so /sales/monday keeps working.
          blood_units:   num(d.blood_units),
          blood_cash:    num(d.blood_cash),
          stretch_units: num(d.stretch_units),
          stretch_cash:  num(d.stretch_cash),
          cash_collected_target: num(d.blood_cash),
          calls_closed_target:   num(d.blood_units),
          calls_shown_target:    0,
          notes: d.notes || null,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        if (j.schema_missing) {
          setErr("Database schema missing — apply supabase/migrations/0057_closer_projections.sql.");
        } else if (res.status === 401) {
          setErr('Session expired. Refresh the page and log back in.');
        } else {
          setErr(j.error || `Save failed (HTTP ${res.status})`);
        }
        return;
      }
      setSavedWeek(week_start);
      setTimeout(() => setSavedWeek(s => (s === week_start ? null : s)), 1800);
      load();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setSavingWeek(null);
    }
  }

  function copyPrevToCurrent() {
    if (!data) return;
    const curIdx = data.weeks.findIndex(w => relWeek(w.week_start, w.week_end, today) === 'current');
    if (curIdx <= 0) return;
    const prev = data.weeks[curIdx - 1];
    const cur = data.weeks[curIdx];
    setDrafts(p => ({
      ...p,
      [cur.week_start]: {
        blood_units:   prev.blood_units   ? String(prev.blood_units)   : '',
        blood_cash:    prev.blood_cash    ? String(prev.blood_cash)    : '',
        stretch_units: prev.stretch_units ? String(prev.stretch_units) : '',
        stretch_cash:  prev.stretch_cash  ? String(prev.stretch_cash)  : '',
        notes:         readNotes(prev),
      },
    }));
    setActiveWeekStart(cur.week_start);
  }

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16 text-white/40 text-sm">
        <Loader2 size={16} className="animate-spin mr-2" /> Loading projections…
      </div>
    );
  }
  if (!data) return null;

  const sortedWeeks = [...data.weeks].sort((a, b) => a.week_start.localeCompare(b.week_start));
  const activeIdx = sortedWeeks.findIndex(w => w.week_start === activeWeekStart);
  const activeWeek = activeIdx >= 0 ? sortedWeeks[activeIdx] : sortedWeeks[sortedWeeks.length - 1];
  const activeDraft = activeWeek ? drafts[activeWeek.week_start] : null;
  const activeRel = activeWeek ? relWeek(activeWeek.week_start, activeWeek.week_end, today) : 'current';
  const isLocked = activeWeek
    ? activeRel === 'past' && (activeWeek.blood_units > 0 || activeWeek.blood_cash > 0)
    : false;

  // Projection History — only weeks where the closer ACTUALLY set a
  // goal. Pat 2026-05-19: was showing fake "0 blood / 0 stretch
  // vs N units actual" rows for past weeks where no projection was
  // committed, which read as misleading red — the closer didn't miss,
  // they just hadn't set a goal yet.
  const history = sortedWeeks
    .filter(w => relWeek(w.week_start, w.week_end, today) === 'past')
    .filter(w => w.blood_units > 0 || w.blood_cash > 0 || w.stretch_units > 0 || w.stretch_cash > 0)
    .sort((a, b) => b.week_start.localeCompare(a.week_start))
    .slice(0, 6);

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1480px] mx-auto">
      {data.schema_missing && (
        <div className="bg-amber-900/30 border border-amber-700/50 rounded-lg p-3 text-xs text-amber-100 flex items-start gap-2">
          <AlertTriangle size={14} className="text-amber-400 mt-0.5 flex-shrink-0" />
          <div>
            <div className="font-semibold text-amber-200">Database setup required</div>
            <div className="mt-0.5">
              The projections table doesn&apos;t exist yet. Apply <code className="font-mono bg-black/40 px-1 rounded">supabase/migrations/0057_closer_projections.sql</code> to enable saving targets.
            </div>
          </div>
        </div>
      )}

      {err && (
        <div className="bg-rose-900/40 border border-rose-600 rounded px-4 py-2 text-sm text-rose-100">
          ⚠ {err}
        </div>
      )}

      {/* Week navigator */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex items-center gap-2">
          <button
            onClick={() => { if (activeIdx > 0) setActiveWeekStart(sortedWeeks[activeIdx - 1].week_start); }}
            disabled={activeIdx <= 0}
            className="p-1.5 rounded border border-white/[0.08] text-white/60 hover:bg-white/[0.04] disabled:opacity-30 disabled:cursor-not-allowed"
            title="Previous week"
          >
            <ChevronLeft size={14} />
          </button>
          <div className="text-sm font-semibold text-white inline-flex items-center gap-2">
            <Calendar size={13} className="text-orange-400" />
            {activeWeek && (
              <>
                <span>{fmtRange(activeWeek.week_start, activeWeek.week_end)}</span>
                <span className={`text-[10px] uppercase tracking-wider font-bold ${
                  activeRel === 'current' ? 'text-orange-400'
                  : activeRel === 'future' ? 'text-cyan-400'
                  : 'text-white/30'
                }`}>
                  {activeRel}
                </span>
              </>
            )}
          </div>
          <button
            onClick={() => { if (activeIdx >= 0 && activeIdx < sortedWeeks.length - 1) setActiveWeekStart(sortedWeeks[activeIdx + 1].week_start); }}
            disabled={activeIdx === sortedWeeks.length - 1}
            className="p-1.5 rounded border border-white/[0.08] text-white/60 hover:bg-white/[0.04] disabled:opacity-30 disabled:cursor-not-allowed"
            title="Next week"
          >
            <ChevronRight size={14} />
          </button>
        </div>
        <div className="inline-flex items-center gap-2">
          {activeRel !== 'past' && (
            <button
              onClick={copyPrevToCurrent}
              className="text-[11px] inline-flex items-center gap-1 px-2.5 py-1.5 bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] rounded text-white/60 hover:text-white"
            >
              Copy last week
            </button>
          )}
          <button
            onClick={() => {
              const cur = sortedWeeks.find(w => relWeek(w.week_start, w.week_end, today) === 'current');
              if (cur) setActiveWeekStart(cur.week_start);
            }}
            className="text-[11px] inline-flex items-center gap-1 px-2.5 py-1.5 bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] rounded text-white/60 hover:text-white"
          >
            Jump to this week
          </button>
        </div>
      </div>

      {activeWeek && activeDraft && (
        <>
          {/* Blood + Stretch goal cards — direct inputs */}
          <div className={`bg-white/[0.02] border rounded-xl p-5 space-y-5 ${
            activeRel === 'current' ? 'border-orange-700/40 ring-1 ring-orange-700/20' : 'border-white/[0.06]'
          }`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="text-sm text-white font-semibold inline-flex items-center gap-2">
                <Target size={14} className="text-orange-400" />
                Weekly goals
              </div>
              <div className="text-[11px] text-white/40">
                Commit to Blood (bare minimum) + Stretch (push target)
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <GoalInputCard
                tone="blood"
                title="Blood Goal"
                subtitle="Bare minimum I will accept"
                units={activeDraft.blood_units}
                cash={activeDraft.blood_cash}
                actualUnits={activeWeek.daily_actuals.reduce((s, d) => s + d.units, 0)}
                actualCash={activeWeek.cash_collected_actual}
                locked={isLocked}
                onUnits={v => setDrafts(p => ({ ...p, [activeWeek.week_start]: { ...activeDraft, blood_units: v } }))}
                onCash={v => setDrafts(p => ({ ...p, [activeWeek.week_start]: { ...activeDraft, blood_cash: v } }))}
              />
              <GoalInputCard
                tone="stretch"
                title="Stretch Goal"
                subtitle="Should hit 75–80% of the time"
                units={activeDraft.stretch_units}
                cash={activeDraft.stretch_cash}
                actualUnits={activeWeek.daily_actuals.reduce((s, d) => s + d.units, 0)}
                actualCash={activeWeek.cash_collected_actual}
                locked={isLocked}
                onUnits={v => setDrafts(p => ({ ...p, [activeWeek.week_start]: { ...activeDraft, stretch_units: v } }))}
                onCash={v => setDrafts(p => ({ ...p, [activeWeek.week_start]: { ...activeDraft, stretch_cash: v } }))}
              />
            </div>

            {/* Performance Notes */}
            <div>
              <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold mb-1.5">
                Performance Notes
              </div>
              <textarea
                value={activeDraft.notes}
                onChange={(e) => setDrafts(p => ({ ...p, [activeWeek.week_start]: { ...activeDraft, notes: e.target.value } }))}
                disabled={isLocked}
                placeholder="What worked? What needs to change? What's the plan to hit blood + stretch?"
                rows={2}
                className="w-full bg-black/40 border border-white/[0.08] focus:border-orange-500 rounded-lg px-3 py-2 text-sm text-white/80 placeholder:text-white/20 outline-none disabled:opacity-60 resize-none"
              />
            </div>

            {/* Save + provenance */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="text-[11px] text-white/30">
                {activeWeek.set_by && (
                  <>Last set by <span className="text-white/50">{activeWeek.set_by}</span>
                    {activeWeek.updated_at && (
                      <> · {new Date(activeWeek.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</>
                    )}
                  </>
                )}
              </div>
              {!isLocked && (
                <button
                  onClick={() => saveWeek(activeWeek.week_start)}
                  disabled={savingWeek === activeWeek.week_start || data.schema_missing}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-orange-600 hover:bg-orange-500 disabled:opacity-40 rounded-md text-sm font-semibold text-white"
                >
                  {savingWeek === activeWeek.week_start
                    ? <><Loader2 size={13} className="animate-spin" /> Saving…</>
                    : savedWeek === activeWeek.week_start
                      ? <><Check size={13} /> Saved</>
                      : <><Save size={13} /> Save projection</>}
                </button>
              )}
            </div>
          </div>

          {/* Today's target — what they need to close + collect TODAY to
              stay on pace for Blood. Only shown when the active week IS
              the current week (it's nonsense for past/future). */}
          {activeRel === 'current' && (
            <TodaysTargetCard
              week={activeWeek}
              blood={num(activeDraft.blood_units)}
              bloodCash={num(activeDraft.blood_cash)}
              today={today}
            />
          )}

          {/* Daily Tracker */}
          <DailyTrackerCard
            week={activeWeek}
            blood={num(activeDraft.blood_units)}
            bloodCash={num(activeDraft.blood_cash)}
            stretch={num(activeDraft.stretch_units)}
            stretchCash={num(activeDraft.stretch_cash)}
            today={today}
          />
        </>
      )}

      {/* Projection History */}
      {history.length > 0 && (
        <ProjectionHistoryCard weeks={history} />
      )}
    </div>
  );
}

// ─── Components ──────────────────────────────────────────────────────────

function GoalInputCard({
  tone, title, subtitle, units, cash, actualUnits, actualCash, locked, onUnits, onCash,
}: {
  tone: 'blood' | 'stretch';
  title: string;
  subtitle: string;
  units: string;
  cash: string;
  actualUnits: number;
  actualCash: number;
  locked: boolean;
  onUnits: (v: string) => void;
  onCash: (v: string) => void;
}) {
  const isBlood = tone === 'blood';
  const border = isBlood
    ? 'border-rose-900/40 bg-rose-900/10'
    : 'border-amber-900/40 bg-amber-900/10';
  const titleColor = isBlood ? 'text-rose-300' : 'text-amber-300';
  const focusBorder = isBlood ? 'focus:border-rose-500' : 'focus:border-amber-500';
  const emoji = isBlood ? '🩸' : '🔥';

  const unitsNum = num(units);
  const cashNum = num(cash);
  const unitHit = unitsNum > 0 && actualUnits >= unitsNum;
  const cashHit = cashNum > 0 && actualCash >= cashNum;
  const hit = unitsNum > 0 && cashNum > 0 && unitHit && cashHit;
  const unitPct = unitsNum > 0 ? Math.round((actualUnits / unitsNum) * 100) : null;
  const cashPct = cashNum > 0 ? Math.round((actualCash / cashNum) * 100) : null;

  return (
    <div className={`rounded-xl border p-5 ${border}`}>
      <div className="flex items-start justify-between gap-2 mb-4">
        <div>
          <div className={`text-xs uppercase tracking-wider font-bold inline-flex items-center gap-1.5 ${titleColor}`}>
            <span className="text-base">{emoji}</span>
            {title}
          </div>
          <div className="text-[10px] text-white/30 mt-0.5">{subtitle}</div>
        </div>
        {hit && (
          <span className="text-[10px] font-bold px-2 py-1 bg-emerald-900/40 text-emerald-200 border border-emerald-700/40 rounded inline-flex items-center gap-1">
            <span>✅</span> HIT
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {/* Units */}
        <div>
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold mb-1">Units</div>
          <div className="flex items-baseline gap-1.5">
            <input
              type="text"
              inputMode="numeric"
              value={units}
              onChange={(e) => onUnits(e.target.value.replace(/[^0-9]/g, ''))}
              disabled={locked}
              placeholder={locked ? '—' : '0'}
              onFocus={(e) => e.target.select()}
              className={`w-20 bg-transparent border-b border-gray-700 ${focusBorder} outline-none text-white tabular-nums text-3xl font-bold py-0.5 disabled:opacity-60 disabled:cursor-not-allowed`}
            />
            <span className="text-sm text-white/30 font-normal">units</span>
          </div>
          <div className="text-[10px] text-white/40 mt-1">
            Actual: <span className={unitHit ? 'text-emerald-300 font-semibold' : 'text-white/70'}>{actualUnits}</span>
            {unitPct != null && (
              <span className="ml-1 text-white/30">({unitPct}%)</span>
            )}
          </div>
        </div>

        {/* Cash */}
        <div>
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold mb-1">Cash</div>
          <div className="flex items-baseline gap-1">
            <span className="text-white/30 text-xl">$</span>
            <input
              type="text"
              inputMode="numeric"
              value={cash}
              onChange={(e) => onCash(e.target.value.replace(/[^0-9.]/g, ''))}
              disabled={locked}
              placeholder={locked ? '—' : '0'}
              onFocus={(e) => e.target.select()}
              className={`flex-1 min-w-0 bg-transparent border-b border-gray-700 ${focusBorder} outline-none text-white tabular-nums text-3xl font-bold py-0.5 disabled:opacity-60 disabled:cursor-not-allowed`}
            />
          </div>
          <div className="text-[10px] text-white/40 mt-1">
            Actual: <span className={cashHit ? 'text-emerald-300 font-semibold' : 'text-white/70'}>{fmtUSDk(actualCash)}</span>
            {cashPct != null && (
              <span className="ml-1 text-white/30">({cashPct}%)</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Today's Target — "what do you need to close TODAY to stay on pace
 * for your Blood goal?" Pat 2026-05-19. The math redistributes
 * the remaining Blood gap across the remaining days in the week
 * (today + future), giving the closer one number to chase RIGHT NOW.
 *
 *   units_needed_today = ceil((blood - cumulative_actual) / days_remaining)
 *   cash_needed_today  = ceil((bloodCash - cumulative_cash) / days_remaining)
 *
 * Days remaining = today + future days through Sunday (so 6 days on
 * Tuesday morning, 1 day on Sunday). When the closer is already at
 * or above Blood, shows "Blood crushed — chase Stretch" instead.
 *
 * Also exported for use on the Closer Overview tab so the same number
 * shows up on the main dashboard. See computeTodaysTarget below.
 */
export function computeTodaysTarget(args: {
  blood: number;
  bloodCash: number;
  cumUnits: number;
  cumCash: number;
  daily_actuals: DailyActual[];
  today: string;
}): {
  unitsToday: number;
  cashToday: number;
  daysRemaining: number;
  bloodHit: boolean;
} {
  const { blood, bloodCash, cumUnits, cumCash, daily_actuals, today } = args;
  // Count remaining days: today + every day with date > today in the
  // week. The daily_actuals array already covers Mon-Sun for the active
  // week, so this is just a filter.
  const daysRemaining = daily_actuals.filter(d => d.date >= today).length || 1;
  const unitsGap = Math.max(0, blood - cumUnits);
  const cashGap = Math.max(0, bloodCash - cumCash);
  const unitsToday = Math.ceil(unitsGap / daysRemaining);
  const cashToday = Math.ceil(cashGap / daysRemaining);
  const bloodHit = blood > 0 && cumUnits >= blood && cumCash >= bloodCash;
  return { unitsToday, cashToday, daysRemaining, bloodHit };
}

function TodaysTargetCard({
  week, blood, bloodCash, today,
}: {
  week: WeekProjection;
  blood: number;
  bloodCash: number;
  today: string;
}) {
  if (blood <= 0 && bloodCash <= 0) {
    return (
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5 text-sm text-white/40">
        Set a Blood goal above to see today&apos;s target.
      </div>
    );
  }
  const cumUnits = week.daily_actuals
    .filter(d => d.date < today)
    .reduce((s, d) => s + d.units, 0);
  const cumCash = week.daily_actuals
    .filter(d => d.date < today)
    .reduce((s, d) => s + d.cash, 0);
  const { unitsToday, cashToday, daysRemaining, bloodHit } = computeTodaysTarget({
    blood, bloodCash, cumUnits, cumCash, daily_actuals: week.daily_actuals, today,
  });

  if (bloodHit) {
    return (
      <div className="rounded-xl border border-emerald-700/50 bg-emerald-900/20 p-5">
        <div className="text-[10px] uppercase tracking-wider font-bold text-emerald-300 inline-flex items-center gap-1.5">
          <span className="text-base">🎯</span> Today&apos;s target
        </div>
        <div className="text-xl font-bold text-emerald-200 mt-1">
          ✅ Blood crushed — chase Stretch
        </div>
        <div className="text-[11px] text-white/50 mt-1">
          Cumulative {cumUnits} units / {fmtUSDk(cumCash)} already exceeds Blood. Now go for the stretch goal.
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-orange-700/40 bg-orange-900/10 p-5">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <div className="text-[10px] uppercase tracking-wider font-bold text-orange-300 inline-flex items-center gap-1.5">
          <span className="text-base">🎯</span> Today&apos;s target
        </div>
        <div className="text-[11px] text-white/40">
          To stay on pace for Blood · {daysRemaining} day{daysRemaining === 1 ? '' : 's'} left this week
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-black/30 rounded-lg p-4">
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Units today</div>
          <div className="text-3xl font-bold text-white tabular-nums mt-1">
            {unitsToday}
            <span className="text-sm text-white/40 font-normal ml-1">units</span>
          </div>
          <div className="text-[10px] text-white/40 mt-1">
            Done this week: <span className="text-white/70">{cumUnits}</span>{' '}
            of <span className="text-white/70">{blood}</span>{' '}
            (<span className={cumUnits >= blood ? 'text-emerald-300' : 'text-rose-300'}>
              {Math.max(0, blood - cumUnits)} to go
            </span>)
          </div>
        </div>
        <div className="bg-black/30 rounded-lg p-4">
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Cash today</div>
          <div className="text-3xl font-bold text-white tabular-nums mt-1">
            {fmtUSDk(cashToday)}
          </div>
          <div className="text-[10px] text-white/40 mt-1">
            Done this week: <span className="text-white/70">{fmtUSDk(cumCash)}</span>{' '}
            of <span className="text-white/70">{fmtUSDk(bloodCash)}</span>{' '}
            (<span className={cumCash >= bloodCash ? 'text-emerald-300' : 'text-rose-300'}>
              {fmtUSDk(Math.max(0, bloodCash - cumCash))} to go
            </span>)
          </div>
        </div>
      </div>
    </div>
  );
}

function DailyTrackerCard({
  week, blood, bloodCash, stretch, stretchCash, today,
}: {
  week: WeekProjection;
  blood: number;
  bloodCash: number;
  stretch: number;
  stretchCash: number;
  today: string;
}) {
  const totalUnits = week.daily_actuals.reduce((s, d) => s + d.units, 0);
  const totalCash = week.daily_actuals.reduce((s, d) => s + d.cash, 0);

  // Cumulative pace — Pat's spreadsheet model. Each day's pace is
  // "where the closer SHOULD be at end of this day if pacing evenly to
  // hit Blood". 7-day even distribution (closers may work weekends).
  //
  //   expectedByEndOf(dayIdx)   = blood × (dayIdx + 1) / 7
  //   expectedByStartOf(dayIdx) = blood × dayIdx / 7
  //   pace = cum_actual vs expectedByEndOf
  //
  // Pat 2026-05-19 nuance: TODAY can't be judged "Off track" —
  // the day isn't over yet, they still have the rest of the day to
  // close the gap. So today's row compares cum against
  // expectedByStartOfToday (i.e. end of yesterday) so today's partial
  // actuals aren't penalised. Pasts days use end-of-day as before;
  // future days return 'na'.
  const rows = (() => {
    const sorted = [...week.daily_actuals].sort((a, b) => a.date.localeCompare(b.date));
    let cumUnits = 0;
    let cumCash = 0;
    return sorted.map((d, i) => {
      const isFuture = d.date > today;
      const isToday = d.date === today;
      if (isFuture) {
        // Don't fold future days into cum (no actuals yet).
        return { d, cumUnits, cumCash, expectedUnits: 0, expectedCash: 0, isFuture: true, isToday: false, dayIdx: i };
      }
      cumUnits += d.units;
      cumCash += d.cash;
      // For PAST days, judge against end-of-day expected.
      // For TODAY, judge against END-of-YESTERDAY expected so a partial
      //   day doesn't get penalised for not being done.
      const denomEnd = i + 1;
      const denomToday = i; // end-of-yesterday
      const expectedUnits = blood * (isToday ? denomToday : denomEnd) / 7;
      const expectedCash = bloodCash * (isToday ? denomToday : denomEnd) / 7;
      return { d, cumUnits, cumCash, expectedUnits, expectedCash, isFuture: false, isToday, dayIdx: i };
    });
  })();

  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5">
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <div className="text-[11px] uppercase tracking-wider text-white/40 font-semibold inline-flex items-center gap-2">
          <Calendar size={11} /> Daily Tracker
        </div>
        <div className="text-[10px] text-white/30">
          Pace = cumulative actual vs <span className="text-white/50">blood × (day ÷ 7)</span>
        </div>
      </div>
      <div className="overflow-x-auto -mx-2">
        <table className="w-full text-sm border-separate border-spacing-0">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-white/30">
              <th className="text-left font-semibold px-2 py-1.5">Day</th>
              <th className="text-right font-semibold px-2 py-1.5">Units</th>
              <th className="text-right font-semibold px-2 py-1.5">Cash</th>
              <th className="text-right font-semibold px-2 py-1.5">Unit Pace</th>
              <th className="text-right font-semibold px-2 py-1.5">Cash Pace</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ d, cumUnits, cumCash, expectedUnits, expectedCash, isFuture, isToday }) => {
              const isPast = d.date < today;
              // For TODAY: never show "Off track" — the day isn't done.
              // If they entered today on pace or ahead → 'above' / 'onpace'.
              // If they entered today behind → 'catchup' (amber, not red)
              //   so they see they need to make ground without the
              //   harsh "Off track" badge while the day is still in play.
              const unitPace: Pace = isFuture
                ? 'na'
                : isToday
                  ? todayPace(cumUnits, expectedUnits, blood)
                  : paceFromCum(cumUnits, expectedUnits);
              const cashPace: Pace = isFuture
                ? 'na'
                : isToday
                  ? todayPace(cumCash, expectedCash, bloodCash)
                  : paceFromCum(cumCash, expectedCash);
              const labels = fmtDayLabel(d.date);
              return (
                <tr key={d.date} className={isToday ? 'bg-orange-900/10' : ''}>
                  <td className="px-2 py-2 border-t border-white/[0.04]">
                    <span className={`font-bold ${isToday ? 'text-orange-300' : isPast ? 'text-white' : 'text-white/80'}`}>{labels.label}</span>
                    <span className="text-white/30 text-[11px] ml-1.5 font-normal">{labels.sub}</span>
                    {isToday && (
                      <span className="ml-2 text-[9px] uppercase tracking-wider font-bold text-orange-400">Today</span>
                    )}
                  </td>
                  <td className={`px-2 py-2 text-right tabular-nums border-t border-white/[0.04] ${
                    isPast || isToday ? 'text-white' : 'text-white/40'
                  }`}>{d.units}</td>
                  <td className={`px-2 py-2 text-right tabular-nums border-t border-white/[0.04] ${
                    isPast || isToday ? 'text-white' : 'text-white/40'
                  }`}>{fmtUSD(d.cash)}</td>
                  <td className={`px-2 py-2 text-right border-t border-white/[0.04] ${paceCellBg(unitPace)}`}><PaceBadge p={unitPace}/></td>
                  <td className={`px-2 py-2 text-right border-t border-white/[0.04] ${paceCellBg(cashPace)}`}><PaceBadge p={cashPace}/></td>
                </tr>
              );
            })}
            {/* Total row — week-level hit/miss */}
            <tr>
              <td className="px-2 py-2 font-bold text-white border-t border-white/[0.08]">Total</td>
              <td className="px-2 py-2 text-right tabular-nums font-bold text-emerald-300 border-t border-white/[0.08]">{totalUnits}</td>
              <td className="px-2 py-2 text-right tabular-nums font-bold text-emerald-300 border-t border-white/[0.08]">{fmtUSD(totalCash)}</td>
              <td className="px-2 py-2 text-right border-t border-white/[0.08]">
                <WeekTotalBadge actual={totalUnits} blood={blood} stretch={stretch} week={week} today={today} />
              </td>
              <td className="px-2 py-2 text-right border-t border-white/[0.08]">
                <WeekTotalBadge actual={totalCash} blood={bloodCash} stretch={stretchCash} week={week} today={today} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

type Pace = 'above' | 'onpace' | 'off' | 'catchup' | 'na';

/** Cumulative pace classifier — what the closer's pace looks like at the
 *  end of the day in question. Three buckets:
 *
 *    ≥ 100% of expected → "Above target"  (✅ green)
 *    ≥  85% of expected → "On pace"       (⏳ amber)
 *    <  85% of expected → "Off track"     (⚠️ rose)
 *
 *  Returns 'na' when the target itself is zero (closer hasn't set a
 *  goal yet) — no point rating progress against a target that doesn't
 *  exist. */
function paceFromCum(cumActual: number, expected: number): Pace {
  if (expected <= 0) return 'na';
  const pct = cumActual / expected;
  if (pct >= 1) return 'above';
  if (pct >= 0.85) return 'onpace';
  return 'off';
}

/** Pace classifier for TODAY's row. Pat 2026-05-19: "they can't be
 *  off track if today is Tuesday and the day isn't finished yet."
 *
 *  Today's expected is end-of-YESTERDAY (passed in via the rows loop)
 *  so today's partial actuals aren't unfairly penalised. Buckets:
 *
 *    cum ≥ expected → 'above' / 'onpace' (same threshold as past days)
 *    cum < expected → 'catchup'  ← NEW: amber "Catch up today" — not red
 *
 *  The catchup state surfaces the gap from yesterday's miss without
 *  the harsh red treatment, since today is still in play. */
function todayPace(cumActual: number, expectedAtStartOfToday: number, weeklyTarget: number = 0): Pace {
  // No weekly target set at all → not applicable. Distinguishes "no goal"
  // from "Monday morning" so an unset closer doesn't see fake green.
  if (weeklyTarget <= 0 && expectedAtStartOfToday <= 0) return 'na';
  // Monday case (or any first day of week). expectedAtStartOfToday = 0
  // because no full day has passed yet — neutral on pace.
  if (expectedAtStartOfToday <= 0) return 'onpace';
  const pct = cumActual / expectedAtStartOfToday;
  if (pct >= 1) return 'above';
  if (pct >= 0.85) return 'onpace';
  return 'catchup';
}

/** Pace cell background fill — Pat 2026-05-19 wants the spreadsheet
 *  look (solid green / amber / rose cells, not bordered badges). Class
 *  goes on the <td>, not the inner badge. */
function paceCellBg(p: Pace): string {
  if (p === 'above')   return 'bg-emerald-500/20';
  if (p === 'onpace')  return 'bg-amber-500/20';
  if (p === 'off')     return 'bg-rose-500/20';
  if (p === 'catchup') return 'bg-orange-500/20'; // softer than off — today's still in play
  return '';
}

/** Pace badge — native Apple system emojis. Renders as the rounded
 *  full-color glyphs on macOS/iOS. Visually paired with the parent
 *  <td>'s background fill (see paceCellBg) for the spreadsheet effect. */
function PaceBadge({ p }: { p: Pace }) {
  if (p === 'na') return <span className="text-white/20 text-base">—</span>;
  if (p === 'above') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-200">
        <span>✅</span> Above target
      </span>
    );
  }
  if (p === 'onpace') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-200">
        <span>⏳</span> On pace
      </span>
    );
  }
  if (p === 'catchup') {
    // Today, behind on entry. Day's still in play — surface the gap
    // without the red "Off track" stigma. Pat 2026-05-19.
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-200">
        <span>📌</span> Catch up today
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-200">
      <span>⚠️</span> Off track
    </span>
  );
}

/**
 * Total-row badge. Mid-week we compare actuals to PROPORTIONAL pace
 * (how much you should have by today), not the full-week target —
 * showing "Below Blood" on Tuesday morning when no one's worked yet
 * is misleading. End-of-week it falls back to absolute hit/miss.
 */
function WeekTotalBadge({
  actual, blood, stretch, week, today,
}: {
  actual: number;
  blood: number;
  stretch: number;
  week: WeekProjection;
  today: string;
}) {
  if (blood <= 0) return <span className="text-white/20">—</span>;

  // Count weekdays (Mon-Fri) elapsed in this week, inclusive of today.
  let weekdaysElapsed = 0;
  for (const d of week.daily_actuals) {
    if (d.date > today) break;
    const dow = new Date(d.date + 'T00:00:00').getDay();
    if (dow >= 1 && dow <= 5) weekdaysElapsed++;
  }
  const isWeekOver = today > week.week_end;

  // End of week → absolute hit/miss
  if (isWeekOver) {
    if (stretch > 0 && actual >= stretch) {
      return <span className="text-[11px] font-bold px-1.5 py-0.5 bg-amber-900/40 text-amber-200 border border-amber-700/40 rounded inline-flex items-center gap-1"><span>🔥</span> Stretch Hit</span>;
    }
    if (actual >= blood) {
      return <span className="text-[11px] font-bold px-1.5 py-0.5 bg-emerald-900/40 text-emerald-200 border border-emerald-700/40 rounded inline-flex items-center gap-1"><span>✅</span> Blood Hit</span>;
    }
    return <span className="text-[11px] font-bold px-1.5 py-0.5 bg-rose-900/40 text-rose-200 border border-rose-700/40 rounded inline-flex items-center gap-1"><span>⚠️</span> Missed</span>;
  }

  // Mid-week → proportional pace
  if (weekdaysElapsed === 0) {
    return <span className="text-[11px] text-white/40">Week not started</span>;
  }
  const expectedByNow = blood * (weekdaysElapsed / 5);
  if (actual >= expectedByNow) {
    return <span className="text-[11px] font-bold px-1.5 py-0.5 bg-emerald-900/30 text-emerald-200 border border-emerald-700/40 rounded inline-flex items-center gap-1"><span>✅</span> On Pace</span>;
  }
  // Stretch consideration mid-week — if they're already above blood pace,
  // call it out separately. Otherwise behind pace.
  if (actual >= blood) {
    return <span className="text-[11px] font-bold px-1.5 py-0.5 bg-emerald-900/40 text-emerald-200 border border-emerald-700/40 rounded inline-flex items-center gap-1"><span>✅</span> Blood Hit Early</span>;
  }
  return <span className="text-[11px] font-bold px-1.5 py-0.5 bg-amber-900/30 text-amber-200 border border-amber-700/40 rounded inline-flex items-center gap-1"><span>⏳</span> Behind Pace</span>;
}

function ProjectionHistoryCard({ weeks }: { weeks: WeekProjection[] }) {
  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5">
      <div className="text-[11px] uppercase tracking-wider text-white/40 font-semibold mb-3">
        Projection History
      </div>
      <div className="overflow-x-auto -mx-2">
        <table className="w-full text-sm border-separate border-spacing-0">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-white/30">
              <th className="text-left font-semibold px-2 py-1.5">Week</th>
              <th className="text-right font-semibold px-2 py-1.5">Blood</th>
              <th className="text-right font-semibold px-2 py-1.5">Stretch</th>
              <th className="text-right font-semibold px-2 py-1.5">Actual</th>
              <th className="text-center font-semibold px-2 py-1.5">Blood</th>
              <th className="text-center font-semibold px-2 py-1.5">Stretch</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map(w => {
              const totalUnits = w.daily_actuals.reduce((s, d) => s + d.units, 0);
              const bloodHit = w.blood_units > 0 && totalUnits >= w.blood_units;
              const stretchHit = w.stretch_units > 0 && totalUnits >= w.stretch_units;
              return (
                <tr key={w.week_start}>
                  <td className="px-2 py-2 border-t border-white/[0.04] text-white/70 font-medium">{fmtRange(w.week_start, w.week_end)}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-white/80 border-t border-white/[0.04]">{w.blood_units} units</td>
                  <td className="px-2 py-2 text-right tabular-nums text-white/80 border-t border-white/[0.04]">{w.stretch_units} units</td>
                  <td className={`px-2 py-2 text-right tabular-nums font-bold border-t border-white/[0.04] ${bloodHit ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {totalUnits} units
                  </td>
                  <td className="px-2 py-2 text-center border-t border-white/[0.04] text-base">
                    {w.blood_units === 0 ? <span className="text-white/20">—</span>
                      : bloodHit ? <span>✅</span>
                      : <span>❌</span>}
                  </td>
                  <td className="px-2 py-2 text-center border-t border-white/[0.04] text-base">
                    {w.stretch_units === 0 ? <span className="text-white/20">—</span>
                      : stretchHit ? <span>✅</span>
                      : <span>❌</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
