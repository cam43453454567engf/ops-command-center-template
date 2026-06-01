// All-team EOD reports endpoint. Powers the "EOD Reports" tab on
// /sales/team. Pulls from t05_eod_reports (Slack #sales-rep-eods parsed
// by lib/parsers/slack/closerEod.ts) and returns the rows grouped by
// most-recent date.
//
// Pat 2026-05-18: Pat wants a single place to read every rep's
// self-reported daily metrics + energy/biology/focus + roll-up notes.
// Surface the raw Slack message verbatim so the qualitative context
// (energy scores, breakdowns, notes) shows through too.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface EodRow {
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

/** Synthetic row representing a missed EOD for a team member on a Mon-Fri.
 *  Lives alongside real EodRow[] in the response so the UI can render them
 *  inline in the day-grouped feed without a parallel data structure. */
interface MissedEodEntry {
  date: string;          // YYYY-MM-DD
  expected_name: string; // canonical display name from t60
  email: string;
  role: 'closer' | 'setter' | 'unknown';
  day_of_week: number;   // 1=Mon … 5=Fri
}

/** Normaliser shared with closer-stats/team-overview — lowercase, strip
 *  domain, collapse separators. Lets "Riley Chen" match "riley". */
function normName(s: string | null | undefined): string {
  if (!s) return '';
  let v = s.toLowerCase().trim();
  v = v.replace(/@acme\.example\.com$/, '');
  v = v.replace(/[._-]/g, ' ').replace(/\s+/g, ' ').trim();
  return v;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const daysParam = url.searchParams.get('days');
  const days = daysParam ? Math.max(1, Math.min(3650, Number(daysParam))) : 30;
  const closer = (url.searchParams.get('closer') ?? '').trim();

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const today = new Date();
  const since = new Date(today);
  since.setDate(today.getDate() - days);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const start = iso(since);
  const end = iso(today);

  // Cap at 2000 to keep the list view responsive — well above what 7-8
  // reps post in any reasonable window.
  let q = sb
    .from('t05_eod_reports')
    .select(
      'id, date, closer_name, calls_booked, calls_shown, calls_closed, no_shows, calls_cancelled, cash_collected, contracted_revenue, revenue_generated, offers_given, new_calls, follow_up_calls, show_rate, close_rate, cancellation_rate, feedback, raw_message, slack_ts',
    )
    .gte('date', start)
    .lte('date', end)
    .order('date', { ascending: false })
    .order('closer_name', { ascending: true })
    .limit(2000);

  if (closer) {
    q = q.ilike('closer_name', `%${closer}%`);
  }

  const { data, error } = await q;
  if (error) {
    console.error('[api/sales/eod-reports] query error:', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const reports = (data ?? []) as EodRow[];

  // Distinct closer names across the full window (not the filtered list) so
  // the dropdown stays stable as the user toggles a person on/off.
  let allClosers: string[] = [];
  {
    const { data: allRows } = await sb
      .from('t05_eod_reports')
      .select('closer_name')
      .gte('date', start)
      .lte('date', end)
      .limit(5000);
    allClosers = Array.from(
      new Set(((allRows ?? []) as { closer_name: string | null }[])
        .map((r) => (r.closer_name ?? '').trim())
        .filter(Boolean)),
    ).sort();
  }

  // ─── Missed EOD detection ─────────────────────────────────────────────
  // Pat 2026-05-19: flag any active team member who didn't submit a
  // Closer EOD on a Mon-Fri in the requested window. Sat/Sun is optional
  // (reps may or may not work weekends). Auto-discovers new team members
  // via t60_closer_profiles — no hardcoded names.
  //
  // We exclude active members who have ZERO Closer EODs in the last 60d.
  // That's how we skip pure setters (Marco, Devin) who post a different
  // EOD format; if anyone starts posting Closer EODs they get flagged from
  // that point forward automatically.
  let missed: MissedEodEntry[] = [];
  try {
    const { data: profileRows } = await sb
      .from('t60_closer_profiles')
      .select('closer_email, full_name, role, nicknames, is_active')
      .eq('is_active', true)
      .limit(200);
    type Profile = {
      closer_email: string;
      full_name: string | null;
      role: 'closer' | 'setter' | null;
      nicknames: string[] | null;
    };
    const profiles = (profileRows ?? []) as Profile[];

    // Who actually submits Closer EODs? Pull distinct names from t05 over a
    // wide back-window so we don't false-flag someone who only posts setter
    // EODs in a different format.
    const wideStart = (() => {
      const d = new Date(today);
      d.setDate(today.getDate() - 60);
      return iso(d);
    })();
    const { data: wideRows } = await sb
      .from('t05_eod_reports')
      .select('closer_name')
      .gte('date', wideStart)
      .lte('date', end)
      .limit(5000);
    const everSubmittedKeys = new Set<string>();
    for (const r of (wideRows ?? []) as { closer_name: string | null }[]) {
      const k = normName(r.closer_name);
      if (k) everSubmittedKeys.add(k);
    }

    /** Does this profile have at least one closer-EOD on record (anywhere
     *  in the wide window)? Uses the first-name fallback so "riley" in t60
     *  matches "Riley Chen" in t05. */
    function profileSubmitsCloserEod(p: Profile): boolean {
      const emailKey = normName(p.closer_email);
      const nameKey = normName(p.full_name);
      const candidates = [
        emailKey,
        nameKey,
        emailKey.split(' ')[0],
        nameKey.split(' ')[0],
        ...(p.nicknames ?? []).map(n => normName(n).split(' ')[0]),
      ].filter(Boolean);
      for (const k of candidates) {
        if (everSubmittedKeys.has(k)) return true;
        for (const existing of everSubmittedKeys) {
          // Reciprocal first-name match (mirrors team-overview logic)
          if (existing.split(' ')[0] === k || k.split(' ')[0] === existing) return true;
        }
      }
      return false;
    }

    const expectedTeam = profiles.filter(profileSubmitsCloserEod);

    // Index existing submissions by (date|firstNameKey) for fast lookup.
    const submittedByDateName = new Set<string>();
    for (const r of reports) {
      const k = normName(r.closer_name);
      const firstName = k.split(' ')[0];
      submittedByDateName.add(`${r.date}|${k}`);
      if (firstName) submittedByDateName.add(`${r.date}|${firstName}`);
    }

    // Walk every Mon-Fri date in the window, check each expected team
    // member, append a missed entry if they didn't submit.
    const today0 = new Date(today);
    today0.setHours(0, 0, 0, 0);
    for (let d = new Date(since); d <= today0; d.setDate(d.getDate() + 1)) {
      const day = d.getDay(); // 0=Sun, 1=Mon … 6=Sat
      if (day === 0 || day === 6) continue; // skip weekends
      const dateIso = iso(d);
      for (const p of expectedTeam) {
        const emailKey = normName(p.closer_email);
        const nameKey = normName(p.full_name);
        const firstName = (nameKey || emailKey).split(' ')[0];
        const hit =
          submittedByDateName.has(`${dateIso}|${emailKey}`) ||
          submittedByDateName.has(`${dateIso}|${nameKey}`) ||
          submittedByDateName.has(`${dateIso}|${firstName}`);
        if (!hit) {
          missed.push({
            date: dateIso,
            expected_name: p.full_name || p.closer_email,
            email: p.closer_email,
            role: (p.role ?? 'unknown') as MissedEodEntry['role'],
            day_of_week: day,
          });
        }
      }
    }
    // Filter by ?closer= if the user has a person selected — apply the
    // same name-substring match the reports query uses.
    if (closer) {
      const needle = closer.toLowerCase();
      missed = missed.filter(m =>
        m.expected_name.toLowerCase().includes(needle) ||
        m.email.toLowerCase().includes(needle)
      );
    }
  } catch (e) {
    // Don't fail the whole endpoint if compliance detection has an issue —
    // just return empty missed[]. Real EOD rows still render.
    console.error('[api/sales/eod-reports] missed detection error:', e);
  }

  return NextResponse.json({
    reports,
    days,
    range: { start, end },
    closers: allClosers,
    missed,
  });
}
