// Per-closer aggregate stats for the Closer Profile Overview tab.
//
// GET /api/sales/closer-stats?closer=<email>&timeframe=week|month|quarter
//
// Returns { current, previous, trend } where:
//   current  = stats for the most recent complete period (this week / month / quarter)
//   previous = stats for the period immediately prior (last week / etc)
//   trend    = array of the last 8 periods (oldest → newest) for sparklines
//
// Stats source: t05_eod_reports (already synced from #sales-rep-eods).
// Closer match is case-insensitive on closer_name OR closer_email. Some
// EODs use first names only ("Casey" vs "casey@..."), so we normalize
// to a comparable key matching the AI Funnel logic.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { eodShows, eodBooked } from '@/lib/sales/eodShows';

export const dynamic = 'force-dynamic';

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
  show_rate: number;     // showed / (showed + no_shows) — cancels excluded
  cancel_rate: number;   // cancelled / booked
  close_rate: number;    // closed / showed
  cash_per_call: number; // cash / showed
  upfront_cash_pct: number; // cash / contracted
  /** Capacity: booked / (8 × business_days). > 100% = overbooked.
   *  Pat 2026-05-19 — baseline is 8 calls/day. */
  capacity_pct: number;
  days_reported: number;
}

function normCloserKey(s: string | null | undefined): string {
  if (!s) return '';
  let v = s.toLowerCase().trim();
  v = v.replace(/@acme\.example\.com$/, '');
  v = v.replace(/[._-]/g, ' ').replace(/\s+/g, ' ').trim();
  return v;
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Build the [start, end] ranges for the current period + the N periods
 * preceding it (for sparkline trend). Weeks are ROLLING 7-day windows
 * ending today, not calendar Mon-Sun weeks. Pat 2026-05-18:
 *   "This should be the last 7 days compared to the 7 days before
 *    instead of a [calendar] week." Calendar-week math meant clicking
 *    W on a Monday showed just that day's data (zero numbers right
 *    after EOD posts roll over). Rolling 7-day always has a full
 *    week of trailing data. */
function buildPeriods(timeframe: Timeframe, periodsBack: number): Array<{ start: Date; end: Date }> {
  const out: Array<{ start: Date; end: Date }> = [];
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  if (timeframe === 'week') {
    // Rolling 7-day windows ending today.
    //   Current = today - 6 .. today (7 days inclusive)
    //   Previous = today - 13 .. today - 7
    for (let i = periodsBack - 1; i >= 0; i--) {
      const end = new Date(now);
      end.setDate(now.getDate() - i * 7);
      const start = new Date(end);
      start.setDate(end.getDate() - 6);
      out.push({ start, end });
    }
  } else if (timeframe === 'month') {
    for (let i = periodsBack - 1; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 0);
      out.push({ start, end });
    }
  } else {
    // quarter — 3-month blocks aligned to Jan/Apr/Jul/Oct
    for (let i = periodsBack - 1; i >= 0; i--) {
      const m = now.getMonth() - i * 3;
      const qStart = new Date(now.getFullYear(), m - (m % 3), 1);
      const qEnd = new Date(qStart.getFullYear(), qStart.getMonth() + 3, 0);
      out.push({ start: qStart, end: qEnd });
    }
  }
  return out;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const closerRaw = (url.searchParams.get('closer') ?? '').trim();
  const timeframe = (url.searchParams.get('timeframe') ?? 'week') as Timeframe;
  if (!closerRaw) return NextResponse.json({ error: 'closer required' }, { status: 400 });
  if (!['week', 'month', 'quarter'].includes(timeframe)) {
    return NextResponse.json({ error: 'timeframe must be week|month|quarter' }, { status: 400 });
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Pull 8 periods back so we have current, previous, and a 6-period
  // tail for the sparkline.
  const PERIODS = 8;
  const periods = buildPeriods(timeframe, PERIODS);
  const overallStart = isoDate(periods[0].start);
  const overallEnd = isoDate(periods[periods.length - 1].end);

  const { data: rows } = await sb
    .from('t05_eod_reports')
    .select('date, closer_name, calls_booked, calls_shown, no_shows, calls_cancelled, calls_closed, offers_given, cash_collected, revenue_generated, deposits')
    .gte('date', overallStart)
    .lte('date', overallEnd)
    .limit(5000);

  const closerKey = normCloserKey(closerRaw);
  // Also match by first name since Slack EODs often use first name only
  // ("Casey" vs "casey@acme.example.com").
  const closerFirstName = closerKey.split(' ')[0] ?? '';

  const filtered = ((rows ?? []) as Array<{
    date: string; closer_name: string; calls_booked: number | null;
    calls_shown: number | null; no_shows: number | null;
    calls_cancelled: number | null; calls_closed: number | null;
    offers_given: number | null;
    cash_collected: number | null; revenue_generated: number | null; deposits: number | null;
  }>).filter(r => {
    const k = normCloserKey(r.closer_name);
    if (!k) return false;
    if (k === closerKey) return true;
    // First-name fuzzy match (handle "Casey" → "casey" key)
    if (closerFirstName && k === closerFirstName) return true;
    // Reciprocal first-name match — email "riley@..." should still
    // claim EOD rows logged as "Riley Chen".
    const kFirst = k.split(' ')[0];
    if (closerFirstName && kFirst === closerFirstName) return true;
    return false;
  });

  function statsFor(start: Date, end: Date): PeriodStats {
    const s = isoDate(start);
    const e = isoDate(end);
    const inRange = filtered.filter(r => r.date >= s && r.date <= e);
    const agg = {
      calls_booked: 0, calls_shown: 0, no_shows: 0, calls_cancelled: 0,
      calls_closed: 0, cash_collected: 0, revenue_generated: 0, deposits: 0,
      days_reported: new Set<string>(),
    };
    for (const r of inRange) {
      // eodBooked()/eodShows() correct the new emoji-EOD format's blank
      // "Booked"/"Showed" boxes by reconstructing from the day's resolved load.
      // See src/lib/sales/eodShows.ts.
      agg.calls_booked += eodBooked(r);
      agg.calls_shown += eodShows(r);
      agg.no_shows += Number(r.no_shows ?? 0);
      agg.calls_cancelled += Number(r.calls_cancelled ?? 0);
      agg.calls_closed += Number(r.calls_closed ?? 0);
      agg.cash_collected += Number(r.cash_collected ?? 0);
      agg.revenue_generated += Number(r.revenue_generated ?? 0);
      agg.deposits += Number(r.deposits ?? 0);
      if (r.date) agg.days_reported.add(r.date);
    }
    // Pat 2026-05-18: show rate denominator EXCLUDES cancels. A cancel
    // today might be for a future call, so it doesn't belong in "how many
    // of today's scheduled calls actually happened." Industry-standard
    // alternative is shown / (shown + no_shows + cancelled) but Pat
    // wants cancels factored out across every surface. Keep this in sync
    // with /api/sales/closer-stats/public + /api/sales/team-overview +
    // EodReportsView.
    const scheduled = agg.calls_shown + agg.no_shows;
    // Capacity: 8 calls/day × business days (Mon-Fri) in the window.
    // Pat 2026-05-19. Mirror the team-overview formula.
    let bizDays = 0;
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const dow = d.getDay();
      if (dow >= 1 && dow <= 5) bizDays++;
    }
    const capacityDenom = Math.max(1, bizDays) * 8;
    return {
      start: s, end: e,
      calls_booked: agg.calls_booked,
      calls_shown: agg.calls_shown,
      no_shows: agg.no_shows,
      calls_cancelled: agg.calls_cancelled,
      calls_closed: agg.calls_closed,
      cash_collected: agg.cash_collected,
      revenue_generated: agg.revenue_generated,
      deposits: agg.deposits,
      show_rate: scheduled > 0 ? (agg.calls_shown / scheduled) * 100 : 0,
      cancel_rate: agg.calls_booked > 0 ? (agg.calls_cancelled / agg.calls_booked) * 100 : 0,
      close_rate: agg.calls_shown > 0 ? (agg.calls_closed / agg.calls_shown) * 100 : 0,
      cash_per_call: agg.calls_shown > 0 ? agg.cash_collected / agg.calls_shown : 0,
      upfront_cash_pct: agg.revenue_generated > 0 ? (agg.cash_collected / agg.revenue_generated) * 100 : 0,
      capacity_pct: (agg.calls_booked / capacityDenom) * 100,
      days_reported: agg.days_reported.size,
    };
  }

  const trend = periods.map(p => statsFor(p.start, p.end));
  const current = trend[trend.length - 1];
  const previous = trend.length >= 2 ? trend[trend.length - 2] : null;

  return NextResponse.json({
    closer_email: closerRaw,
    timeframe,
    current,
    previous,
    trend,
  });
}
