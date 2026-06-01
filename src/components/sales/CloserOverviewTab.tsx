// Overview tab on the Closer Profile page.
//
// Pat 2026-05-14 (Ship C): rebuilt to match the spec screenshot.
//   1. Timeframe filter — W / M / Q (unchanged)
//   2. Range subtitle ("Week of May 12 vs May 5")
//   3. 12 KPI cards in a 6x2 grid — current vs previous-period delta
//      with arrow indicators (matching the team-summary strip)
//   4. Projection vs Actual — This Week — three columns:
//        🩸 Blood Goal | 🩸 Stretch Goal | Actual + Hit/Miss badge
//      Pulled from t61_closer_projections via /api/sales/projections.
//   5. 8-period trend — 4 sparklines (Close Rate / Cash per Call /
//      Show Rate / Cash Collected). Bars replaced with smooth lines.

'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, ArrowUp, ArrowDown, AlertTriangle, Check, Minus, Trophy } from 'lucide-react';

type Timeframe = 'week' | 'month' | 'quarter';

interface PeriodStats {
  start: string;
  end: string;
  calls_booked: number;
  calls_shown: number;
  no_shows: number;
  calls_cancelled: number;
  calls_closed: number;
  cash_collected: number;
  revenue_generated: number;
  deposits: number;
  show_rate: number;
  cancel_rate?: number;
  close_rate: number;
  cash_per_call: number;
  upfront_cash_pct?: number;
  /** Capacity = booked / (8 × business days). > 100% = overbooked. */
  capacity_pct?: number;
  days_reported: number;
}

interface StatsResponse {
  closer_email: string;
  timeframe: Timeframe;
  current: PeriodStats;
  previous: PeriodStats | null;
  trend: PeriodStats[];
}

interface WeekProjection {
  week_start: string;
  week_end: string;
  blood_units: number;
  blood_cash: number;
  stretch_units: number;
  stretch_cash: number;
  cash_collected_actual: number;
  calls_closed_actual: number;
  daily_actuals?: Array<{ date: string; units: number; cash: number }>;
}
interface ProjectionsResponse {
  weeks: WeekProjection[];
  schema_missing: boolean;
}

const fmtUSD = (n: number) => `$${Math.round(n).toLocaleString()}`;
const fmtUSDShort = (n: number) => {
  if (Math.abs(n) >= 1000) return `$${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `$${Math.round(n).toLocaleString()}`;
};
const fmtPct = (n: number) => `${Math.round(n)}%`;
const fmtNum = (n: number) => Math.round(n).toLocaleString();

function fmtRange(start: string, end: string, tf: Timeframe): string {
  const s = new Date(start + 'T00:00:00');
  const e = new Date(end + 'T00:00:00');
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  // Pat 2026-05-18: rolling 7-day window ending today, not calendar
  // Mon-Sun. Label "Last 7 days · <start>–<end>" so user sees the span.
  if (tf === 'week') {
    return `Last 7 days · ${s.toLocaleDateString('en-US', opts)} – ${e.toLocaleDateString('en-US', opts)}`;
  }
  if (tf === 'month') return s.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const q = Math.floor(s.getMonth() / 3) + 1;
  return `Q${q} ${s.getFullYear()}`;
}

export default function CloserOverviewTab({
  closerEmail,
  buildStatsUrl,
  buildProjectionsUrl,
}: {
  closerEmail: string;
  buildStatsUrl?: (timeframe: Timeframe) => string;
  /** Optional URL for the per-week projection block. Defaults to
   * internal cookie-auth /api/sales/projections. */
  buildProjectionsUrl?: () => string;
}) {
  const [timeframe, setTimeframe] = useState<Timeframe>('week');
  const [data, setData] = useState<StatsResponse | null>(null);
  const [projections, setProjections] = useState<ProjectionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const u = buildStatsUrl
      ? buildStatsUrl(timeframe)
      : `/api/sales/closer-stats?closer=${encodeURIComponent(closerEmail)}&timeframe=${timeframe}`;
    setLoading(true);
    setErr(null);
    fetch(u)
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'load failed');
        return j as StatsResponse;
      })
      .then(setData)
      .catch(e => setErr(String(e instanceof Error ? e.message : e)))
      .finally(() => setLoading(false));
  }, [closerEmail, timeframe, buildStatsUrl]);

  // Projections only matter on the Week timeframe (Blood/Stretch is a
  // weekly target). Skip the fetch on Month/Quarter to avoid noise.
  useEffect(() => {
    if (timeframe !== 'week') { setProjections(null); return; }
    const u = buildProjectionsUrl
      ? buildProjectionsUrl()
      : `/api/sales/projections?closer=${encodeURIComponent(closerEmail)}`;
    fetch(u).then(r => r.json()).then(j => setProjections(j as ProjectionsResponse)).catch(() => setProjections(null));
  }, [closerEmail, timeframe, buildProjectionsUrl]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-12 text-white/40 text-sm">
        <Loader2 size={14} className="animate-spin mr-2" /> Loading stats…
      </div>
    );
  }
  if (err) {
    return <div className="bg-rose-900/40 border border-rose-600 rounded px-4 py-2 text-sm text-rose-100 mx-6 my-4">⚠ {err}</div>;
  }
  if (!data) return null;

  const cur = data.current;
  const prev = data.previous;

  const thisWeekStart = cur.start;
  const proj = timeframe === 'week' && projections
    ? projections.weeks.find(w => w.week_start === thisWeekStart)
    : null;

  return (
    <div className="px-6 py-5 space-y-5 max-w-[1480px] mx-auto">
      {/* Timeframe filter + range subtitle */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex rounded-md border border-gray-700 overflow-hidden text-xs">
          {(['week', 'month', 'quarter'] as const).map(tf => (
            <button
              key={tf}
              onClick={() => setTimeframe(tf)}
              className={`px-3 py-1.5 transition-colors ${
                timeframe === tf
                  ? 'bg-blue-700/60 text-white'
                  : 'bg-black/30 text-white/40 hover:bg-gray-800 hover:text-white'
              }`}
            >
              {tf[0].toUpperCase()}
            </button>
          ))}
        </div>
        <div className="text-sm text-white/40">
          {fmtRange(cur.start, cur.end, timeframe)}
          {prev && (
            <span className="text-white/20 ml-2">
              vs {fmtRange(prev.start, prev.end, timeframe)}
            </span>
          )}
        </div>
      </div>

      {/* 12 KPI cards — 6x2 grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <KpiCard label="Calls Booked"    current={cur.calls_booked}    previous={prev?.calls_booked    ?? null} fmt={fmtNum} />
        <KpiCard label="Capacity"        current={cur.capacity_pct ?? 0} previous={prev?.capacity_pct ?? null} fmt={fmtPct} />
        <KpiCard label="Calls Showed"    current={cur.calls_shown}     previous={prev?.calls_shown     ?? null} fmt={fmtNum} />
        <KpiCard label="No-Shows"        current={cur.no_shows}        previous={prev?.no_shows        ?? null} fmt={fmtNum} invertColor />
        <KpiCard label="Show Rate"       current={cur.show_rate}       previous={prev?.show_rate       ?? null} fmt={fmtPct} />
        <KpiCard label="Cancel Rate"     current={cur.cancel_rate ?? 0} previous={prev?.cancel_rate ?? null}    fmt={fmtPct} invertColor />
        <KpiCard label="Closed"          current={cur.calls_closed}    previous={prev?.calls_closed    ?? null} fmt={fmtNum} />
        <KpiCard label="Close Rate"      current={cur.close_rate}      previous={prev?.close_rate      ?? null} fmt={fmtPct} />
        <KpiCard label="Cash Collected"  current={cur.cash_collected}  previous={prev?.cash_collected  ?? null} fmt={fmtUSDShort} />
        <KpiCard label="UF Cash %"       current={cur.upfront_cash_pct ?? 0} previous={prev?.upfront_cash_pct ?? null} fmt={fmtPct} />
        <KpiCard label="Contracted Rev"  current={cur.revenue_generated} previous={prev?.revenue_generated ?? null} fmt={fmtUSDShort} />
        <KpiCard label="Cash / Call"     current={cur.cash_per_call}   previous={prev?.cash_per_call   ?? null} fmt={fmtUSD} />
      </div>

      {/* Today's target — what they need to close + collect TODAY to
          stay on pace for their Blood goal. Drives lead-routing decisions
          and gives the closer a single number to chase before the next
          call. Only shown on the Week timeframe (Blood/Stretch is weekly). */}
      {timeframe === 'week' && (
        <TodaysTargetStrip proj={proj ?? null} />
      )}

      {/* Projection vs Actual — This Week (Blood / Stretch / Actual) */}
      {timeframe === 'week' && (
        <BloodStretchBlock proj={proj ?? null} actualUnits={cur.calls_closed} actualCash={cur.cash_collected} />
      )}

      {/* Performance trends — rut detection + drill-down */}
      <PerformanceTrendsBlock trend={data.trend} timeframe={timeframe} />
    </div>
  );
}

function labelFor(start: string, tf: Timeframe): string {
  const d = new Date(start + 'T00:00:00');
  if (tf === 'week')  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (tf === 'month') return d.toLocaleDateString('en-US', { month: 'short' });
  const q = Math.floor(d.getMonth() / 3) + 1;
  return `Q${q}`;
}

function KpiCard({
  label, current, previous, fmt, invertColor,
}: {
  label: string;
  current: number;
  previous: number | null;
  fmt: (n: number) => string;
  invertColor?: boolean;
}) {
  const delta = previous == null ? null : current - previous;
  const positive = invertColor ? (delta != null && delta < 0) : (delta != null && delta > 0);
  const negative = invertColor ? (delta != null && delta > 0) : (delta != null && delta < 0);
  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-3">
      <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">{label}</div>
      <div className="text-lg font-bold text-white tabular-nums mt-0.5">{fmt(current)}</div>
      <div className="text-[10px] mt-0.5 flex items-center gap-1">
        {delta == null ? (
          <span className="text-white/20">no prior</span>
        ) : delta === 0 ? (
          <span className="text-white/30">flat</span>
        ) : (
          <span className={`inline-flex items-center gap-0.5 font-medium ${positive ? 'text-emerald-300' : negative ? 'text-rose-300' : 'text-white/30'}`}>
            {delta > 0 ? <ArrowUp size={9}/> : <ArrowDown size={9}/>}
            {delta > 0 ? '+' : ''}{fmt(delta)}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Today's target — "what do you need to hit TODAY to stay on pace for
 * your Blood goal?" Pat 2026-05-19. Math redistributes the remaining
 * gap across the days left in the week. Lives at the top of the closer
 * Overview so it's the first thing they see when they open their profile.
 *
 *   units_today = ceil((blood_units - cum_actual_units) / days_remaining)
 *   cash_today  = ceil((blood_cash  - cum_actual_cash)  / days_remaining)
 *
 * days_remaining = today + remaining future days in this week.
 *
 * When Blood is already crushed, switches to a green "crushed" state
 * prompting the closer to push for Stretch.
 */
function TodaysTargetStrip({ proj }: { proj: WeekProjection | null }) {
  if (!proj || (proj.blood_units <= 0 && proj.blood_cash <= 0)) return null;

  const todayIso = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const daily = proj.daily_actuals ?? [];
  // Cumulative through end of yesterday — today's actuals get added LIVE
  // throughout the day so we always show "what's left to hit by Sunday."
  const cumUnits = daily.filter(d => d.date < todayIso).reduce((s, d) => s + d.units, 0);
  const cumCash = daily.filter(d => d.date < todayIso).reduce((s, d) => s + d.cash, 0);
  // Days remaining: today + future days in this week. Fallback to 1
  // when the week is over (no division by zero).
  const daysRemaining = Math.max(1, daily.filter(d => d.date >= todayIso).length);

  const unitsGap = Math.max(0, proj.blood_units - cumUnits);
  const cashGap = Math.max(0, proj.blood_cash - cumCash);
  const unitsToday = Math.ceil(unitsGap / daysRemaining);
  const cashToday = Math.ceil(cashGap / daysRemaining);
  const bloodHit = proj.blood_units > 0 && cumUnits >= proj.blood_units && cumCash >= proj.blood_cash;

  if (bloodHit) {
    return (
      <div className="rounded-xl border border-emerald-700/50 bg-emerald-900/20 p-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div className="text-[10px] uppercase tracking-wider font-bold text-emerald-300 inline-flex items-center gap-1.5">
              <span className="text-base">🎯</span> Today&apos;s target
            </div>
            <div className="text-base font-bold text-emerald-200 mt-1">
              ✅ Blood crushed — chase Stretch now
            </div>
          </div>
          <div className="text-[11px] text-white/50">
            {cumUnits} units · {fmtUSDShort(cumCash)} done · Blood was {proj.blood_units} units / {fmtUSDShort(proj.blood_cash)}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-orange-700/40 bg-orange-900/10 p-4">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <div className="text-[10px] uppercase tracking-wider font-bold text-orange-300 inline-flex items-center gap-1.5">
          <span className="text-base">🎯</span> Today&apos;s target to stay on pace
        </div>
        <div className="text-[11px] text-white/40">
          {daysRemaining} day{daysRemaining === 1 ? '' : 's'} left this week
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-black/30 rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Units today</div>
          <div className="text-2xl font-bold text-white tabular-nums mt-0.5">
            {unitsToday}
            <span className="text-sm text-white/40 font-normal ml-1">units</span>
          </div>
          <div className="text-[10px] text-white/40 mt-0.5">
            {cumUnits} of {proj.blood_units} done ·{' '}
            <span className="text-rose-300">{Math.max(0, proj.blood_units - cumUnits)} to go</span>
          </div>
        </div>
        <div className="bg-black/30 rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold">Cash today</div>
          <div className="text-2xl font-bold text-white tabular-nums mt-0.5">
            {fmtUSDShort(cashToday)}
          </div>
          <div className="text-[10px] text-white/40 mt-0.5">
            {fmtUSDShort(cumCash)} of {fmtUSDShort(proj.blood_cash)} done ·{' '}
            <span className="text-rose-300">{fmtUSDShort(Math.max(0, proj.blood_cash - cumCash))} to go</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function BloodStretchBlock({
  proj, actualUnits, actualCash,
}: {
  proj: WeekProjection | null;
  actualUnits: number;
  actualCash: number;
}) {
  const hasGoals = !!(proj && (proj.blood_units > 0 || proj.blood_cash > 0 || proj.stretch_units > 0 || proj.stretch_cash > 0));
  const bloodHit   = proj && actualUnits >= proj.blood_units && actualCash >= proj.blood_cash;
  const stretchHit = proj && actualUnits >= proj.stretch_units && actualCash >= proj.stretch_cash;

  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5">
      <div className="text-sm text-white font-semibold mb-3">Projection vs Actual — This Week</div>
      {!hasGoals ? (
        <div className="text-xs text-white/30 italic">
          No Blood / Stretch goals set for this week yet. Open the Projections tab to commit your week.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <GoalCard label="🩸 BLOOD GOAL"   accent="text-rose-300"   border="border-rose-900/40 bg-rose-900/10"
            units={proj!.blood_units} cash={proj!.blood_cash}/>
          <GoalCard label="🩸 STRETCH GOAL" accent="text-amber-300"  border="border-amber-900/40 bg-amber-900/10"
            units={proj!.stretch_units} cash={proj!.stretch_cash}/>
          <div className="rounded-lg border border-gray-700 bg-black/30 p-3">
            <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold mb-1">ACTUAL</div>
            <div className="text-lg font-bold text-white tabular-nums">
              {actualUnits} units / {fmtUSD(actualCash)}
            </div>
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              {stretchHit ? (
                <span className="text-[10px] font-bold px-1.5 py-0.5 bg-amber-900/40 text-amber-200 border border-amber-700/40 rounded">✅ Stretch Hit</span>
              ) : bloodHit ? (
                <span className="text-[10px] font-bold px-1.5 py-0.5 bg-emerald-900/40 text-emerald-200 border border-emerald-700/40 rounded">✅ Blood Hit</span>
              ) : (
                <span className="text-[10px] font-bold px-1.5 py-0.5 bg-rose-900/40 text-rose-200 border border-rose-700/40 rounded">⚠ Below Blood</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function GoalCard({ label, accent, border, units, cash }: {
  label: string; accent: string; border: string; units: number; cash: number;
}) {
  return (
    <div className={`rounded-lg border p-3 ${border}`}>
      <div className={`text-[10px] uppercase tracking-wider font-bold ${accent}`}>{label}</div>
      <div className="text-lg font-bold text-white tabular-nums mt-1">
        {units} units / {fmtUSD(cash)}
      </div>
    </div>
  );
}

/**
 * Performance trends block — the closer's 8-period view, designed to answer
 * three questions at a glance:
 *   1. Where are we vs our own baseline? (above / below / sustained drop)
 *   2. What's our ceiling? (peak)
 *   3. What changed this period vs last? (WoW delta)
 *
 * Rut detection logic (from Pat's "Keys To High Performance" SOP):
 *   - 5%-point sustained drop in CLOSE RATE over 30 days = real rut
 *   - Anything smaller / shorter = regression to the mean (don't panic)
 *
 * For non-rate metrics ($/call, cash collected) we use a 20%-of-baseline
 * threshold since cash swings naturally. For rates we use a flat 5pp.
 * "Sustained" = last 3 periods all below baseline by the threshold.
 */
interface KpiDef {
  key: 'close_rate' | 'cash_per_call' | 'show_rate' | 'cash_collected';
  label: string;
  description: string;
  fmt: (n: number) => string;
  color: string;
  isRate: boolean; // true → 5pp threshold, false → 20% of baseline
}

const KPI_DEFS: KpiDef[] = [
  { key: 'close_rate',     label: 'Close Rate',     description: 'closed ÷ shown', fmt: fmtPct,      color: '#60a5fa', isRate: true  },
  { key: 'cash_per_call',  label: 'Cash / Call',    description: 'cash ÷ shown',   fmt: fmtUSD,      color: '#34d399', isRate: false },
  { key: 'show_rate',      label: 'Show Rate',      description: 'shown ÷ booked', fmt: fmtPct,      color: '#c084fc', isRate: true  },
  { key: 'cash_collected', label: 'Cash Collected', description: 'total cash',     fmt: fmtUSDShort, color: '#fbbf24', isRate: false },
];

function PerformanceTrendsBlock({ trend, timeframe }: { trend: PeriodStats[]; timeframe: Timeframe }) {
  const periodLabel = timeframe === 'week' ? '7-day windows' : timeframe === 'month' ? 'months' : 'quarters';

  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-4">
        <div>
          <div className="text-sm text-white font-semibold">Performance trends</div>
          <div className="text-[11px] text-white/40 mt-0.5">
            Last 8 {periodLabel} · hover any bar for that {timeframe}&apos;s breakdown
          </div>
        </div>
        <div className="text-[10px] uppercase tracking-wider text-white/30 flex items-center gap-3">
          <span className="inline-flex items-center gap-1"><span className="inline-block w-2 h-2 bg-emerald-400/70 rounded-sm"/> above baseline</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-2 h-2 bg-red-500/70 rounded-sm"/> below</span>
          <span className="inline-flex items-center gap-1"><span className="inline-block w-2 h-2 bg-orange-500 rounded-sm"/> current</span>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {KPI_DEFS.map(kpi => (
          <PerformanceKpiCard key={kpi.key} kpi={kpi} trend={trend} timeframe={timeframe} />
        ))}
      </div>
    </div>
  );
}

function PerformanceKpiCard({
  kpi, trend, timeframe,
}: {
  kpi: KpiDef;
  trend: PeriodStats[];
  timeframe: Timeframe;
}) {
  // Hover-driven drilldown. Defaults to the current (last) period when the
  // cursor isn't over a bar — so the drill-down panel is always populated.
  // Click also works as a tap-to-select fallback on touch devices.
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const values = useMemo(() => trend.map(p => Number(p[kpi.key] ?? 0)), [trend, kpi.key]);
  const stats = useMemo(() => {
    const n = values.length;
    if (n === 0) return null;
    const current = values[n - 1];
    const previous = n >= 2 ? values[n - 2] : 0;
    // Baseline = trailing average excluding the current period. Falls back
    // gracefully if we don't have enough periods yet.
    const baselineWindow = Math.min(4, Math.max(2, n - 1));
    const baseSlice = values.slice(n - 1 - baselineWindow, n - 1);
    const baseline = baseSlice.length > 0
      ? baseSlice.reduce((a, b) => a + b, 0) / baseSlice.length
      : 0;
    const peak = Math.max(...values);
    const peakIdx = values.lastIndexOf(peak);
    const wow = current - previous;
    const wowPctDelta = previous > 0 ? ((current - previous) / previous) * 100 : null;
    const vsBaseline = current - baseline;
    const vsBaselinePctDelta = baseline > 0 ? ((current - baseline) / baseline) * 100 : null;

    // Rut threshold — flat 5pp for rates, 20% of baseline for $ metrics.
    const threshold = kpi.isRate ? 5 : baseline * 0.20;
    // Sustained = last 3 periods all below baseline by threshold.
    const tail = values.slice(-3);
    const sustainedBelow = tail.length === 3 && tail.every(v => v < baseline - threshold);
    const isRut = sustainedBelow && current < baseline - threshold && n >= 4;
    const status: 'rut' | 'healthy' | 'variance' =
      isRut ? 'rut' : current >= baseline ? 'healthy' : 'variance';

    return { current, previous, baseline, peak, peakIdx, wow, wowPctDelta, vsBaseline, vsBaselinePctDelta, status, threshold };
  }, [values, kpi.isRate]);

  if (!stats) return null;

  const max = Math.max(...values, 1);
  // Drill-down always shows something — defaults to the most recent period
  // (the orange "current" bar). Hovering any other bar overrides it.
  const displayedIdx = hoveredIdx ?? values.length - 1;
  const sel = trend[displayedIdx] ?? null;
  const isHovering = hoveredIdx != null;

  const baselineLabel = timeframe === 'week' ? '4-week baseline' : timeframe === 'month' ? '4-month baseline' : '4-quarter baseline';

  return (
    <div className="rounded-lg bg-black/30 border border-white/[0.06] p-4">
      {/* Header: label + current + WoW */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-white/40 font-semibold flex items-center gap-2">
            {kpi.label}
            <span className="text-white/20 normal-case tracking-normal font-normal">{kpi.description}</span>
          </div>
          <div className="text-2xl font-bold text-white tabular-nums mt-0.5">{kpi.fmt(stats.current)}</div>
        </div>
        <div className="text-right">
          {stats.previous === 0 && stats.current === 0 ? (
            <div className="text-[11px] text-white/30">no data</div>
          ) : stats.wow === 0 ? (
            <div className="text-[11px] text-white/30 inline-flex items-center gap-0.5"><Minus size={10}/> flat</div>
          ) : (
            <div className={`text-xs inline-flex items-center gap-0.5 font-semibold ${stats.wow > 0 ? 'text-emerald-300' : 'text-red-400'}`}>
              {stats.wow > 0 ? <ArrowUp size={12}/> : <ArrowDown size={12}/>}
              {stats.wow > 0 ? '+' : '-'}{kpi.fmt(Math.abs(stats.wow))}
              {stats.wowPctDelta != null && (
                <span className="text-white/40 font-normal ml-1">
                  ({stats.wowPctDelta > 0 ? '+' : ''}{Math.round(stats.wowPctDelta)}%)
                </span>
              )}
            </div>
          )}
          <div className="text-[10px] text-white/30 mt-0.5">vs prior period</div>
        </div>
      </div>

      {/* Baseline + Peak strip */}
      <div className="flex items-center justify-between text-[11px] mb-3 flex-wrap gap-y-1">
        <span className="text-white/40">
          {baselineLabel}: <span className="text-white/70 tabular-nums">{kpi.fmt(stats.baseline)}</span>
          {stats.vsBaselinePctDelta != null && Math.abs(stats.vsBaselinePctDelta) >= 1 && (
            <span className={`ml-1 font-medium ${stats.vsBaselinePctDelta > 0 ? 'text-emerald-300' : 'text-red-400'}`}>
              ({stats.vsBaselinePctDelta > 0 ? '+' : ''}{Math.round(stats.vsBaselinePctDelta)}%)
            </span>
          )}
        </span>
        <span className="text-white/40 inline-flex items-center gap-1">
          <Trophy size={10} className="text-amber-400/80"/>
          Peak: <span className="text-white/70 tabular-nums">{kpi.fmt(stats.peak)}</span>
          <span className="text-white/30 text-[10px]">({labelFor(trend[stats.peakIdx]?.start ?? '', timeframe)})</span>
        </span>
      </div>

      {/* Bar chart — hover any bar to update the drill-down below.
          Current bar in vivid orange; other bars green if above baseline,
          red if below. Dashed line marks the baseline. */}
      <div className="relative h-24 mb-1">
        {/* Baseline reference line */}
        {stats.baseline > 0 && (
          <div
            className="absolute left-0 right-0 border-t border-dashed border-white/20 pointer-events-none"
            style={{ top: `${(1 - stats.baseline / max) * 100}%` }}
            title={`baseline: ${kpi.fmt(stats.baseline)}`}
          />
        )}
        <div
          className="flex items-end gap-1 h-full"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {values.map((v, i) => {
            const isCurrent = i === values.length - 1;
            const isHovered = i === hoveredIdx;
            const heightPct = max > 0 ? Math.max((v / max) * 100, 2) : 2;
            const aboveBaseline = v >= stats.baseline;
            // Current bar: bright orange (matches "current week" in projections tab).
            // Other bars: muted green if above baseline, muted red if below.
            const barColor = isCurrent
              ? '#f97316'
              : aboveBaseline
                ? 'rgba(52,211,153,0.55)'
                : 'rgba(239,68,68,0.55)';
            return (
              <button
                key={i}
                onMouseEnter={() => setHoveredIdx(i)}
                onFocus={() => setHoveredIdx(i)}
                onClick={() => setHoveredIdx(i)}
                className={`flex-1 rounded-t transition-all cursor-pointer ${
                  isHovered ? 'opacity-100 brightness-125' : 'opacity-100 hover:brightness-110'
                } ${isHovered ? 'ring-2 ring-white/40 ring-offset-1 ring-offset-black/30' : ''}`}
                style={{
                  height: `${heightPct}%`,
                  backgroundColor: barColor,
                  minHeight: '3px',
                }}
                aria-label={`${labelFor(trend[i].start, timeframe)}: ${kpi.fmt(v)}`}
              />
            );
          })}
        </div>
      </div>

      {/* X-axis labels — first, middle, last */}
      <div className="flex justify-between text-[9px] text-white/30 tabular-nums mb-3">
        <span>{labelFor(trend[0]?.start ?? '', timeframe)}</span>
        <span>{labelFor(trend[Math.floor(trend.length / 2)]?.start ?? '', timeframe)}</span>
        <span>{labelFor(trend[trend.length - 1]?.start ?? '', timeframe)}</span>
      </div>

      {/* Status badge — rut vs variance vs healthy */}
      <StatusBadge status={stats.status} threshold={stats.threshold} isRate={kpi.isRate} />

      {/* Drill-down — always rendered. Shows the current period by default
          (orange bar); hovering any other bar swaps in that period's stats
          live. No click required — eyes follow cursor. */}
      {sel && (
        <div className="mt-3 pt-3 border-t border-white/[0.06]">
          <div className="text-[11px] mb-1.5 flex items-center justify-between">
            <span className={isHovering ? 'text-white/70 font-medium' : 'text-white/40'}>
              {isHovering ? '' : 'Current · '}
              {labelFor(sel.start, timeframe)}
              {timeframe === 'week' && <> – {labelFor(sel.end, timeframe)}</>}
            </span>
            <span className="text-[10px] text-white/20">
              {isHovering ? 'hovering' : 'hover bars to compare'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
            <DrillCell label="Booked" value={fmtNum(sel.calls_booked)} />
            <DrillCell label="Shown"  value={fmtNum(sel.calls_shown)} />
            <DrillCell label="Closed" value={fmtNum(sel.calls_closed)} />
            <DrillCell label="Cash"   value={fmtUSDShort(sel.cash_collected)} />
            <DrillCell label="Show rate"  value={fmtPct(sel.show_rate)} />
            <DrillCell label="Close rate" value={fmtPct(sel.close_rate)} />
          </div>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status, isRate }: { status: 'rut' | 'healthy' | 'variance'; threshold: number; isRate: boolean }) {
  if (status === 'rut') {
    // Rut threshold per the SOP: 5pp for rates (close rate, show rate),
    // 20% of baseline for $ metrics (cash/call, cash collected).
    const tStr = isRate ? '5pp' : '20%';
    return (
      <div className="inline-flex items-start gap-1.5 px-2 py-1 rounded text-[11px] bg-red-900/40 text-red-200 border border-red-700/60 font-medium">
        <AlertTriangle size={11} className="mt-0.5 flex-shrink-0"/>
        <span>Potential rut — last 3 periods all below baseline by &gt;{tStr}. Diagnose energy + process.</span>
      </div>
    );
  }
  if (status === 'healthy') {
    return (
      <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] bg-emerald-900/30 text-emerald-200 border border-emerald-800/50">
        <Check size={11}/> Above baseline — keep doing what's working
      </div>
    );
  }
  return (
    <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-[11px] bg-amber-900/20 text-amber-200 border border-amber-800/40">
      <Minus size={11}/> Below baseline (natural variance — watch the trend)
    </div>
  );
}

function DrillCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-white/40">{label}</span>
      <span className="text-white tabular-nums font-medium">{value}</span>
    </div>
  );
}
