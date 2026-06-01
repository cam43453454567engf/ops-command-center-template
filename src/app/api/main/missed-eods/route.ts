// GET /api/main/missed-eods?from=YYYY-MM-DD&to=YYYY-MM-DD
//
// Audits which closer × business-day combinations don't have an EOD
// report submitted in the given window. Surfaces the data-quality
// gap that breaks the leaderboard (Show% > 100%, $0 cash, etc) when
// closers miss EODs.
//
// Considers a "business day" Mon–Fri (skipping weekends). Returns a
// flat list of misses + per-closer stats so the UI can render a
// "X of Y EODs submitted" indicator.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface MissedDay {
  date: string;
  closer: string;
}

interface CloserCoverage {
  closer: string;
  expected: number;
  submitted: number;
  missed: number;
  missedDates: string[];
  coveragePct: number;
}

export async function GET(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Default window: month-to-date.
  // Pat 2026-05-18: use ET (not UTC) for "today" so evening-ET
  // checks don't roll into tomorrow. Server is UTC, Pat is ET.
  const now = new Date();
  const todayET = now.toLocaleString('sv-SE', { timeZone: 'America/New_York' }).slice(0, 10);
  const today = todayET;
  const [yearET, monthET] = todayET.split('-');
  const monthStart = `${yearET}-${monthET}-01`;
  const from = req.nextUrl.searchParams.get('from') ?? monthStart;
  const to   = req.nextUrl.searchParams.get('to')   ?? today;

  // 1. Pull active closers from the roster (skip CSMs + setters)
  const { data: rosterRows } = await supa
    .from('t90_team_roster')
    .select('name, role, active')
    .eq('active', true);
  const closers = ((rosterRows ?? []) as Array<{ name: string | null; role: string | null }>)
    .filter((r) => r.role !== 'account_manager' && r.role !== 'setter')
    .map((r) => (r.name ?? '').trim())
    .filter(Boolean);

  if (closers.length === 0) {
    return NextResponse.json({
      window: { from, to },
      totalExpected: 0, totalSubmitted: 0, totalMissed: 0,
      byCloser: [], misses: [],
    });
  }

  // 2. Build the set of business days in the window
  const businessDays = enumerateBusinessDays(from, to);

  // 3. Pull every EOD row in the window
  type EodRow = { closer_name: string | null; date: string | null };
  const eodRows: EodRow[] = [];
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supa
      .from('t05_eod_reports')
      .select('closer_name, date')
      .gte('date', from)
      .lte('date', to)
      .range(offset, offset + PAGE - 1)
      .limit(50000);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const batch = (data ?? []) as EodRow[];
    eodRows.push(...batch);
    if (batch.length < PAGE) break;
  }

  // 4. Build closer×date set of submissions. Match on first-name
  // (lowercased) so "Casey" in the EOD form matches "Casey Morgan"
  // in the roster — same canonicalization the closers leaderboard uses.
  const firstWord = (s: string) => s.trim().toLowerCase().split(/\s+/)[0] || '';
  const submitted = new Set<string>(); // key: `${firstWord(closer)}|${date}`
  for (const r of eodRows) {
    const fn = firstWord(r.closer_name ?? '');
    const date = r.date ?? '';
    if (!fn || !date) continue;
    submitted.add(`${fn}|${date}`);
  }

  // 5. Compute misses per roster closer.
  // Pat 2026-05-18: EOD reports for date X are submitted on day X+1
  // (closers fill them out at end of the next morning's stand-up). So
  // TODAY's EOD isn't yet expected — flagging it on the morning of today
  // would always show 'missing' until evening, which is wrong. Cutoff is
  // STRICTLY `< today`, not `<= today`.
  const misses: MissedDay[] = [];
  const byCloser: CloserCoverage[] = [];
  for (const closer of closers) {
    const fn = firstWord(closer);
    const missedDates: string[] = [];
    for (const date of businessDays) {
      if (date >= today) continue; // today's EOD isn't due until tomorrow
      if (!submitted.has(`${fn}|${date}`)) {
        missedDates.push(date);
        misses.push({ date, closer });
      }
    }
    const expected = businessDays.filter((d) => d < today).length;
    const submittedCount = expected - missedDates.length;
    byCloser.push({
      closer,
      expected,
      submitted: submittedCount,
      missed: missedDates.length,
      missedDates,
      coveragePct: expected > 0 ? Math.round((submittedCount / expected) * 100) : 100,
    });
  }

  byCloser.sort((a, b) => b.missed - a.missed || a.closer.localeCompare(b.closer));
  misses.sort((a, b) => a.date.localeCompare(b.date) || a.closer.localeCompare(b.closer));

  return NextResponse.json({
    window: { from, to },
    totalExpected: byCloser.reduce((s, c) => s + c.expected, 0),
    totalSubmitted: byCloser.reduce((s, c) => s + c.submitted, 0),
    totalMissed: misses.length,
    byCloser,
    misses,
  });
}

/** YYYY-MM-DD strings for every Mon-Fri in the inclusive range. */
function enumerateBusinessDays(from: string, to: string): string[] {
  const out: string[] = [];
  const start = new Date(from + 'T00:00:00Z');
  const end   = new Date(to   + 'T00:00:00Z');
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
