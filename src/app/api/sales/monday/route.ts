// Team-wide Monday roll-up. One request → everything Pat needs to
// run the Monday meeting:
//
//   - Last week's range (Mon-Sun, completed)
//   - Team totals (calls booked / shown / closed, cash collected, deals)
//   - Per-closer breakdown:
//       * Last-week actuals
//       * Last-week targets (from t61_closer_projections) — hit/miss
//       * Open + overdue action-item counts (from t63_action_items)
//       * Current week's targets (the plan for THIS week)
//
// Cookie auth. Closers don't hit this — they use their share links.

import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { eodShows, eodBooked } from '@/lib/sales/eodShows';

export const dynamic = 'force-dynamic';

function pad2(n: number) { return String(n).padStart(2, '0'); }
function isoDate(d: Date) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function mondayOf(d: Date): Date {
  const day = d.getDay();
  const offset = day === 0 ? 6 : day - 1;
  const m = new Date(d);
  m.setDate(d.getDate() - offset);
  m.setHours(0, 0, 0, 0);
  return m;
}
function addDays(d: Date, n: number) {
  const out = new Date(d);
  out.setDate(d.getDate() + n);
  return out;
}
function normCloserKey(s: string | null | undefined): string {
  if (!s) return '';
  let v = s.toLowerCase().trim();
  v = v.replace(/@acme\.example\.com$/, '');
  v = v.replace(/[._-]/g, ' ').replace(/\s+/g, ' ').trim();
  return v;
}

interface CloserBlock {
  closer_email: string;
  // Last completed week
  cash_collected_actual: number;
  calls_booked_actual: number;
  calls_shown_actual: number;
  calls_closed_actual: number;
  // Last-week targets (null when no target was set)
  cash_collected_target: number | null;
  calls_shown_target: number | null;
  calls_closed_target: number | null;
  // Action item state
  open_action_items: number;
  overdue_action_items: number;
  // Current-week targets (the plan)
  this_week_cash_target: number | null;
  this_week_shown_target: number | null;
  this_week_closed_target: number | null;
}

export async function GET() {
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Week math — "last week" = the most recently completed Mon-Sun.
  const today = new Date();
  const thisMonday = mondayOf(today);
  const lastMonday = addDays(thisMonday, -7);
  const lastSunday = addDays(lastMonday, 6);
  const thisSunday = addDays(thisMonday, 6);

  const lastWeekStart = isoDate(lastMonday);
  const lastWeekEnd = isoDate(lastSunday);
  const thisWeekStart = isoDate(thisMonday);

  // 1. Closer list — derived from t40_hotlist (same source the overview
  //    page uses). Anyone with a hot-list row is a closer in our world.
  const { data: hotlistRows } = await sb
    .from('t40_hotlist')
    .select('closer_email')
    .is('archived_at', null)
    .limit(5000);
  const closerSet = new Set<string>();
  for (const r of (hotlistRows ?? [])) {
    if (r.closer_email) closerSet.add((r.closer_email as string).toLowerCase());
  }
  const closerEmails = Array.from(closerSet).sort();

  // 2. EOD actuals for the last completed week
  const { data: eodRows } = await sb
    .from('t05_eod_reports')
    .select('date, closer_name, calls_booked, calls_shown, calls_closed, no_shows, calls_cancelled, offers_given, cash_collected')
    .gte('date', lastWeekStart)
    .lte('date', lastWeekEnd)
    .limit(5000);

  // 3. Projections — pull both last-week and this-week in one query
  let projectionsRows: Array<Record<string, unknown>> = [];
  let schema_missing_projections = false;
  {
    const { data, error } = await sb
      .from('t61_closer_projections')
      .select('closer_email, week_start, cash_collected_target, calls_shown_target, calls_closed_target')
      .in('week_start', [lastWeekStart, thisWeekStart]);
    if (error) {
      const code = error.code || '';
      const msg = (error.message || '').toLowerCase();
      if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache')) {
        schema_missing_projections = true;
      }
    } else {
      projectionsRows = data ?? [];
    }
  }

  // 4. Action items — open and overdue per closer (right now, not last week)
  let actionItemRows: Array<Record<string, unknown>> = [];
  let schema_missing_coaching = false;
  {
    const { data, error } = await sb
      .from('t63_action_items')
      .select('closer_email, status, due_at')
      .in('status', ['open', 'checked_in', 'overdue'])
      .limit(5000);
    if (error) {
      const code = error.code || '';
      const msg = (error.message || '').toLowerCase();
      if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache')) {
        schema_missing_coaching = true;
      }
    } else {
      actionItemRows = data ?? [];
    }
  }

  // Build per-closer block
  const nowIso = new Date().toISOString();
  const blocks: CloserBlock[] = closerEmails.map(email => {
    const key = normCloserKey(email);
    const firstName = key.split(' ')[0] ?? '';

    // Aggregate EOD actuals
    let cash = 0, booked = 0, shown = 0, closed = 0;
    for (const r of (eodRows ?? [])) {
      const k = normCloserKey(r.closer_name as string);
      if (!k) continue;
      // Reciprocal first-name match (see team-overview for the why)
      const kFirst = k.split(' ')[0];
      if (k !== key && !(firstName && (k === firstName || kFirst === firstName))) continue;
      cash   += Number(r.cash_collected ?? 0);
      booked += eodBooked(r);
      // eodShows() corrects the new emoji-EOD format's blank "Showed" box.
      shown  += eodShows(r);
      closed += Number(r.calls_closed ?? 0);
    }

    // Targets
    const lastT = projectionsRows.find(p => (p.closer_email as string).toLowerCase() === email && p.week_start === lastWeekStart);
    const thisT = projectionsRows.find(p => (p.closer_email as string).toLowerCase() === email && p.week_start === thisWeekStart);

    // Action items
    let openCount = 0, overdueCount = 0;
    for (const a of actionItemRows) {
      if ((a.closer_email as string).toLowerCase() !== email) continue;
      const status = String(a.status);
      const due = String(a.due_at);
      if (status === 'overdue' || (status === 'open' && due < nowIso)) overdueCount++;
      if (status === 'open' || status === 'checked_in') openCount++;
    }

    return {
      closer_email: email,
      cash_collected_actual: cash,
      calls_booked_actual: booked,
      calls_shown_actual: shown,
      calls_closed_actual: closed,
      cash_collected_target: lastT ? Number(lastT.cash_collected_target ?? 0) : null,
      calls_shown_target:    lastT ? Number(lastT.calls_shown_target ?? 0) : null,
      calls_closed_target:   lastT ? Number(lastT.calls_closed_target ?? 0) : null,
      open_action_items: openCount,
      overdue_action_items: overdueCount,
      this_week_cash_target:   thisT ? Number(thisT.cash_collected_target ?? 0) : null,
      this_week_shown_target:  thisT ? Number(thisT.calls_shown_target ?? 0) : null,
      this_week_closed_target: thisT ? Number(thisT.calls_closed_target ?? 0) : null,
    };
  });

  // Team totals
  const team_totals = {
    cash_collected: blocks.reduce((s, b) => s + b.cash_collected_actual, 0),
    calls_booked:   blocks.reduce((s, b) => s + b.calls_booked_actual, 0),
    calls_shown:    blocks.reduce((s, b) => s + b.calls_shown_actual, 0),
    calls_closed:   blocks.reduce((s, b) => s + b.calls_closed_actual, 0),
    cash_target: blocks.reduce((s, b) => s + (b.cash_collected_target ?? 0), 0),
    shown_target: blocks.reduce((s, b) => s + (b.calls_shown_target ?? 0), 0),
    closed_target: blocks.reduce((s, b) => s + (b.calls_closed_target ?? 0), 0),
    this_week_cash_target: blocks.reduce((s, b) => s + (b.this_week_cash_target ?? 0), 0),
    open_action_items: blocks.reduce((s, b) => s + b.open_action_items, 0),
    overdue_action_items: blocks.reduce((s, b) => s + b.overdue_action_items, 0),
  };

  return NextResponse.json({
    last_week: { start: lastWeekStart, end: lastWeekEnd },
    this_week: { start: thisWeekStart, end: isoDate(thisSunday) },
    team_totals,
    closers: blocks,
    schema_missing_projections,
    schema_missing_coaching,
  });
}
