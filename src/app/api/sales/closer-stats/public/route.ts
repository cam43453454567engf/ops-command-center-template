// Token-authed mirror of /api/sales/closer-stats — used by /h/<token>
// closer-share pages so closers can see their own Overview without a
// dashboard cookie.
//
// GET /api/sales/closer-stats/public?t=<share_token>&timeframe=week|month|quarter
//
// Resolves the closer from the share token (closer-scope only, NOT
// manager scope — managers should use the internal API). Returns the
// same payload shape as the internal endpoint.

import { NextRequest, NextResponse } from 'next/server';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';
import { eodShows, eodBooked } from '@/lib/sales/eodShows';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get('t');
  const timeframe = url.searchParams.get('timeframe') ?? 'week';
  if (!token) return NextResponse.json({ error: 'token required' }, { status: 400 });

  // Resolve token → closer (or manager). Manager-scope can pass ?closer=
  // to drill into a specific closer; closer-scope just uses its own email.
  const auth = await resolveShareTokenFull(token);
  if (!auth) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });

  let closerEmail: string;
  if (auth.scope === 'closer') {
    closerEmail = auth.closer_email;
  } else {
    const closerParam = (url.searchParams.get('closer') ?? '').trim();
    if (!closerParam) return NextResponse.json({ error: 'closer required for manager scope' }, { status: 400 });
    closerEmail = closerParam;
  }

  // Forward to the internal stats endpoint via same-origin fetch. Reuses
  // its computation without duplicating logic. We send the closer + tf
  // params and pass through.
  const internalUrl = new URL('/api/sales/closer-stats', url);
  internalUrl.searchParams.set('closer', closerEmail);
  internalUrl.searchParams.set('timeframe', timeframe);

  // Note: this calls our own /api endpoint, but middleware will block
  // server-to-server fetches without a cookie. Instead, just re-implement
  // the computation here by importing & calling the same supabase logic.
  // Simpler: call the actual computation inline.
  const { getServerSupabaseAsync } = await import('@/lib/supabase/server');
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Inline copy of the period-building + filtering from the internal route.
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
  function buildPeriods(tf: string, n: number) {
    const out: Array<{ start: Date; end: Date }> = [];
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    if (tf === 'week') {
      // Pat 2026-05-18: rolling 7-day windows (today minus 6 ..
      // today), not calendar Mon-Sun. Keeps the W view honest right
      // after EOD-rollover Mondays. Mirrors the internal closer-stats
      // route — keep these two in sync.
      for (let i = n - 1; i >= 0; i--) {
        const end = new Date(now);
        end.setDate(now.getDate() - i * 7);
        const start = new Date(end);
        start.setDate(end.getDate() - 6);
        out.push({ start, end });
      }
    } else if (tf === 'month') {
      for (let i = n - 1; i >= 0; i--) {
        const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 0);
        out.push({ start, end });
      }
    } else {
      for (let i = n - 1; i >= 0; i--) {
        const m = now.getMonth() - i * 3;
        const qStart = new Date(now.getFullYear(), m - (m % 3), 1);
        const qEnd = new Date(qStart.getFullYear(), qStart.getMonth() + 3, 0);
        out.push({ start: qStart, end: qEnd });
      }
    }
    return out;
  }
  const periods = buildPeriods(timeframe, 8);
  const overallStart = isoDate(periods[0].start);
  const overallEnd = isoDate(periods[periods.length - 1].end);

  const { data: rows } = await sb
    .from('t05_eod_reports')
    .select('date, closer_name, calls_booked, calls_shown, no_shows, calls_cancelled, calls_closed, offers_given, cash_collected, revenue_generated, deposits')
    .gte('date', overallStart)
    .lte('date', overallEnd)
    .limit(5000);

  const closerKey = normCloserKey(closerEmail);
  const closerFirstName = closerKey.split(' ')[0] ?? '';
  const filtered = ((rows ?? []) as Array<Record<string, unknown>>).filter((r: Record<string, unknown>) => {
    const k = normCloserKey(r.closer_name as string);
    if (!k) return false;
    if (k === closerKey) return true;
    if (closerFirstName && k === closerFirstName) return true;
    // Reciprocal first-name match (see team-overview for the why)
    const kFirst = k.split(' ')[0];
    if (closerFirstName && kFirst === closerFirstName) return true;
    return false;
  });

  function statsFor(start: Date, end: Date) {
    const s = isoDate(start);
    const e = isoDate(end);
    const inRange = filtered.filter((r) => (r.date as string) >= s && (r.date as string) <= e);
    let calls_booked = 0, calls_shown = 0, no_shows = 0, calls_cancelled = 0;
    let calls_closed = 0, cash_collected = 0, revenue_generated = 0, deposits = 0;
    const days = new Set<string>();
    for (const r of inRange) {
      // eodBooked()/eodShows() correct the new emoji-EOD format's blank
      // "Booked"/"Showed" boxes by reconstructing from the day's resolved load.
      // See src/lib/sales/eodShows.ts.
      calls_booked += eodBooked(r);
      calls_shown += eodShows(r);
      no_shows += Number(r.no_shows ?? 0);
      calls_cancelled += Number(r.calls_cancelled ?? 0);
      calls_closed += Number(r.calls_closed ?? 0);
      cash_collected += Number(r.cash_collected ?? 0);
      revenue_generated += Number(r.revenue_generated ?? 0);
      deposits += Number(r.deposits ?? 0);
      if (r.date) days.add(r.date as string);
    }
    // Pat 2026-05-18: show rate = shown / (shown + no_shows). Cancels
    // excluded — they could be future calls. Mirrors the internal
    // closer-stats route formula. Keep in sync.
    const scheduled = calls_shown + no_shows;
    // Capacity: 8 calls/day × business days (Mon-Fri). Mirror the internal
    // closer-stats + team-overview formula. Pat 2026-05-19.
    let bizDays = 0;
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const dow = d.getDay();
      if (dow >= 1 && dow <= 5) bizDays++;
    }
    const capacityDenom = Math.max(1, bizDays) * 8;
    return {
      start: s, end: e,
      calls_booked, calls_shown, no_shows, calls_cancelled,
      calls_closed, cash_collected, revenue_generated, deposits,
      show_rate: scheduled > 0 ? (calls_shown / scheduled) * 100 : 0,
      cancel_rate: calls_booked > 0 ? (calls_cancelled / calls_booked) * 100 : 0,
      close_rate: calls_shown > 0 ? (calls_closed / calls_shown) * 100 : 0,
      cash_per_call: calls_shown > 0 ? cash_collected / calls_shown : 0,
      upfront_cash_pct: revenue_generated > 0 ? (cash_collected / revenue_generated) * 100 : 0,
      capacity_pct: (calls_booked / capacityDenom) * 100,
      days_reported: days.size,
    };
  }

  const trend = periods.map(p => statsFor(p.start, p.end));
  const current = trend[trend.length - 1];
  const previous = trend.length >= 2 ? trend[trend.length - 2] : null;

  return NextResponse.json({
    closer_email: closerEmail,
    timeframe,
    current,
    previous,
    trend,
  });
}
