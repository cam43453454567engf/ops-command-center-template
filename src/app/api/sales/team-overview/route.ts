// Team Overview — single endpoint that powers the Sales Team Profile
// page. Returns:
//
//   - team_totals: this-week + previous-week totals across all 12 KPIs
//     so the page can render the team-summary strip with deltas
//   - closers: per-closer rich blocks (profile + current week + previous
//     week + 8-week cash sparkline + hot-list counts + coaching score)
//
// Activity numbers (booked/shown/no-shows/cancelled) come from
// t05_eod_reports. Deal numbers (closed-count, cash, contracted)
// come from t06_deals_closed since EOD self-reports lag a day when
// a closer hasn't posted yet. Profile fields fall back to
// derived defaults when t60_closer_profiles isn't applied yet.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { fetchCloserProfiles, deriveFullName, type CloserProfile } from '@/lib/sales/closer-profiles';
import { requireManagerOrCookie } from '@/lib/auth/manager-or-cookie';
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

interface WeekTotals {
  booked: number;
  showed: number;
  noShows: number;
  cancelled: number;
  closed: number;
  cashCollected: number;
  contractedRevenue: number;
  // Derived
  showRate: number;       // showed / (showed + no_shows) — cancels excluded
  cancelRate: number;     // cancelled / booked
  closeRate: number;      // closed / showed
  cashPerCall: number;    // cash / showed
  upfrontCashPct: number; // cash / contracted
  /** Capacity: how full is the calendar relative to 8 calls/day × business
   *  days in the period. > 100% = overbooked. Pat 2026-05-19. */
  capacityPct: number;
}

function emptyWeek(): WeekTotals {
  return { booked: 0, showed: 0, noShows: 0, cancelled: 0, closed: 0, cashCollected: 0, contractedRevenue: 0, showRate: 0, cancelRate: 0, closeRate: 0, cashPerCall: 0, upfrontCashPct: 0, capacityPct: 0 };
}

/** Calls/day baseline for "100% capacity" — Pat's working assumption.
 *  Each closer is sized for 8 calls/day, 5 days/week = 40 calls/week. */
const CALLS_PER_DAY_AT_FULL_CAPACITY = 8;

/** Count Mon-Fri days in [start, end] (both ISO YYYY-MM-DD, inclusive). */
function countBusinessDays(startIso: string, endIso: string): number {
  if (!startIso || !endIso) return 0;
  const s = new Date(startIso + 'T00:00:00');
  const e = new Date(endIso + 'T00:00:00');
  if (e < s) return 0;
  let n = 0;
  for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    const dow = d.getDay();
    if (dow >= 1 && dow <= 5) n++;
  }
  return n;
}

function finalize(w: WeekTotals, businessDays = 5): WeekTotals {
  // Pat 2026-05-18: showRate denominator = shown + no_shows (NOT booked).
  // Booked counts new appointments-set today; cancels can be of future calls.
  // Only shown + no_shows are "calls that were supposed to happen today" and
  // resolve as success/failure. Matches /api/sales/closer-stats + EOD view.
  const scheduled = w.showed + w.noShows;
  const capacityDenom = Math.max(1, businessDays) * CALLS_PER_DAY_AT_FULL_CAPACITY;
  return {
    ...w,
    showRate:       scheduled > 0 ? Math.round((w.showed / scheduled) * 100) : 0,
    cancelRate:     w.booked > 0 ? Math.round((w.cancelled / w.booked) * 100) : 0,
    closeRate:      w.showed > 0 ? Math.round((w.closed / w.showed) * 100) : 0,
    cashPerCall:    w.showed > 0 ? Math.round(w.cashCollected / w.showed) : 0,
    upfrontCashPct: w.contractedRevenue > 0 ? Math.round((w.cashCollected / w.contractedRevenue) * 100) : 0,
    capacityPct:    Math.round((w.booked / capacityDenom) * 100),
  };
}

interface SetterStats {
  dials: number;
  connections: number;
  conversations: number;
  quality_conversations: number;
  appointments_set: number;
  sets_showed: number;
  appointments_triaged: number;
  triages_booked: number;
  triages_dqd: number;
  deals_closed_ht: number;
  deals_closed_lt: number;
  cash_collected_sets: number;
  cash_collected_triages: number;
  low_ticket_cash_collected: number;
  talk_time_minutes: number;
  // Derived
  total_cash_collected: number;
  connect_rate: number;     // connections / dials × 100
  quality_rate: number;     // quality / conversations × 100
  show_rate: number;        // sets_showed / appointments_set × 100
}
function emptySetter(): SetterStats {
  return {
    dials: 0, connections: 0, conversations: 0, quality_conversations: 0,
    appointments_set: 0, sets_showed: 0, appointments_triaged: 0,
    triages_booked: 0, triages_dqd: 0, deals_closed_ht: 0, deals_closed_lt: 0,
    cash_collected_sets: 0, cash_collected_triages: 0, low_ticket_cash_collected: 0,
    talk_time_minutes: 0,
    total_cash_collected: 0, connect_rate: 0, quality_rate: 0, show_rate: 0,
  };
}
function finalizeSetter(s: SetterStats): SetterStats {
  return {
    ...s,
    total_cash_collected: s.cash_collected_sets + s.cash_collected_triages + s.low_ticket_cash_collected,
    connect_rate:  s.dials > 0 ? Math.round((s.connections / s.dials) * 100) : 0,
    quality_rate:  s.conversations > 0 ? Math.round((s.quality_conversations / s.conversations) * 100) : 0,
    show_rate:     s.appointments_set > 0 ? Math.round((s.sets_showed / s.appointments_set) * 100) : 0,
  };
}

interface CloserBlock {
  profile: CloserProfile;
  current: WeekTotals;
  previous: WeekTotals;
  // 8-week cash sparkline (oldest → newest)
  cash_sparkline: number[];
  hot_list_in_flight: number;
  hot_list_closed: number;
  coaching_avg_score: number | null; // /150
  /** Populated for role='setter' from t22_phone_setter_eod_reports.
   *  null for closers (they use the existing WeekTotals fields). */
  setter_current?: SetterStats | null;
  setter_previous?: SetterStats | null;
}

export async function GET(req: NextRequest) {
  if (!(await requireManagerOrCookie(req))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  // When ?archived=1, return only profiles with is_active=false. Otherwise
  // return only the live team. Profiles without a t60 row default to active.
  const archivedView = url.searchParams.get('archived') === '1';

  // ?from=YYYY-MM-DD&to=YYYY-MM-DD — drives the "current" period. If
  // missing, defaults to the current Mon-Sun week (existing behaviour).
  // "Previous" period is the same length ending the day before `from`.
  const fromParam = url.searchParams.get('from');
  const toParam = url.searchParams.get('to');

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // 1. Sparkline window — always last 8 weeks regardless of selected
  //    filter, so trend context stays consistent.
  const today = new Date();
  const thisMonday = mondayOf(today);
  const weeks: Array<{ start: Date; end: Date }> = [];
  for (let i = 7; i >= 0; i--) {
    const start = addDays(thisMonday, -i * 7);
    const end = addDays(start, 6);
    weeks.push({ start, end });
  }

  // Current + previous period. Default = this week.
  function parseDate(s: string | null): Date | null {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const currentFrom = parseDate(fromParam) ?? weeks[weeks.length - 1].start;
  const currentTo   = parseDate(toParam)   ?? weeks[weeks.length - 1].end;
  const lenDays = Math.max(1, Math.round((currentTo.getTime() - currentFrom.getTime()) / 86400000) + 1);
  const previousTo = addDays(currentFrom, -1);
  const previousFrom = addDays(previousTo, -(lenDays - 1));

  // Pull EOD rows covering BOTH the sparkline window and the prev period.
  const fetchStart = isoDate(previousFrom < weeks[0].start ? previousFrom : weeks[0].start);
  const fetchEnd   = isoDate(currentTo   > weeks[weeks.length - 1].end ? currentTo : weeks[weeks.length - 1].end);

  // 2. Closer email list — derived from t40_hotlist (everyone with a row)
  const { data: hotlistRows } = await sb
    .from('t40_hotlist')
    .select('closer_email, status')
    // archived rows have a non-null archived_at timestamp; live rows are null
    .is('archived_at', null)
    .limit(5000);
  const emailSet = new Set<string>();
  const hotListByCloser = new Map<string, { in_flight: number; closed: number }>();
  for (const r of (hotlistRows ?? [])) {
    if (!r.closer_email) continue;
    const e = (r.closer_email as string).toLowerCase();
    emailSet.add(e);
    const bucket = hotListByCloser.get(e) ?? { in_flight: 0, closed: 0 };
    const s = String(r.status ?? '').toLowerCase();
    if (s === 'closed' || s === 'closed_won' || s === 'closed-won' || s === 'won') bucket.closed++;
    else bucket.in_flight++;
    hotListByCloser.set(e, bucket);
  }
  // Also pull all closer-profile emails so archived profiles (which may
  // have no hot-list rows) still show up under the Archived view.
  {
    const { data: profileEmails } = await sb
      .from('t60_closer_profiles')
      .select('closer_email')
      .limit(5000);
    for (const r of (profileEmails ?? [])) {
      if (r.closer_email) emailSet.add((r.closer_email as string).toLowerCase());
    }
  }
  const allEmails = Array.from(emailSet).sort();

  // 3. Profiles (with derived fallbacks)
  const { profiles, schema_missing: profile_schema_missing } = await fetchCloserProfiles(sb, allEmails);

  // 4. Filter the closer list by active/archived state. Profiles without
  //    a t60 row default to is_active=true, so they show in the live view.
  const closerEmails = allEmails.filter(e => {
    const p = profiles.get(e);
    const active = p ? p.is_active : true;
    return archivedView ? !active : active;
  });

  // 4. EOD rows across the union of (current period, previous period,
  //    sparkline window). One query, then bucket in code.
  const { data: eodRows } = await sb
    .from('t05_eod_reports')
    .select('date, closer_name, calls_booked, calls_shown, no_shows, calls_cancelled, calls_closed, offers_given, cash_collected, revenue_generated')
    .gte('date', fetchStart)
    .lte('date', fetchEnd)
    .limit(15000);

  // 4a. Deals from t06_deals_closed in the same window — Pat
  //     2026-05-20: EOD is self-reported and lags a day, which made
  //     "Casey closed yesterday but card still says old cash" a real
  //     problem. We now layer t06 (real-time #new-clients channel
  //     parse) on top of EOD: EOD provides activity (booked/shown/
  //     no-shows/cancelled, only available there), t06 provides
  //     deal results (closed count, cash, contracted).
  const { data: dealRows } = await sb
    .from('t06_deals_closed')
    .select('date_closed, closer, cash_collected, contracted_revenue')
    .gte('date_closed', fetchStart)
    .lte('date_closed', fetchEnd)
    .limit(5000);

  // 4b. Phone setter EODs from t22 (Pat 2026-05-15). Rich format:
  //     dials / connections / conversations / talk time / triage funnel.
  //     Setter cards on the team grid pull from here, NOT t05.
  let setterEodRows: Array<Record<string, unknown>> = [];
  {
    const { data, error } = await sb
      .from('t22_phone_setter_eod_reports')
      .select('*')
      .gte('date', fetchStart)
      .lte('date', fetchEnd)
      .limit(5000);
    if (error) {
      const msg = (error.message || '').toLowerCase();
      // If the table isn't there yet, just continue with empty setter data.
      if (!msg.includes('does not exist') && !msg.includes('schema cache')) {
        // Real error — surface but don't fail the page. Closer cards
        // are unaffected.
        console.warn('t22 read failed:', error.message);
      }
    } else {
      setterEodRows = data ?? [];
    }
  }

  // 5. Coaching avg score per closer (mean overall_score across all logs)
  let coachingByCloser = new Map<string, { sum: number; n: number }>();
  let coaching_schema_missing = false;
  {
    const { data, error } = await sb
      .from('t62_coaching_logs')
      .select('closer_email, overall_score');
    if (error) {
      const code = error.code || '';
      const msg = (error.message || '').toLowerCase();
      if (code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache')) {
        coaching_schema_missing = true;
      }
    } else {
      for (const r of (data ?? [])) {
        const e = (r.closer_email as string).toLowerCase();
        if (r.overall_score == null) continue;
        const bucket = coachingByCloser.get(e) ?? { sum: 0, n: 0 };
        bucket.sum += Number(r.overall_score);
        bucket.n += 1;
        coachingByCloser.set(e, bucket);
      }
    }
  }

  // 6. Build the per-closer blocks
  const currentFromIso = isoDate(currentFrom);
  const currentToIso = isoDate(currentTo);
  const previousFromIso = isoDate(previousFrom);
  const previousToIso = isoDate(previousTo);

  const blocks: CloserBlock[] = closerEmails.map(email => {
    const key = normCloserKey(email);
    const firstName = key.split(' ')[0] ?? '';
    const profile = profiles.get(email)!; // always set (we seed defaults)
    // Nicknames from the profile (e.g. "Jay" for "Devin") — normalised
    // the same way as EOD names so the match below treats them equally.
    const nickFirstNames = (profile.nicknames ?? [])
      .map(n => normCloserKey(n))
      .map(n => n.split(' ')[0])
      .filter(Boolean);

    function nameMatches(k: string): boolean {
      if (!k) return false;
      if (k === key) return true;
      const kFirst = k.split(' ')[0];
      if (firstName && (k === firstName || kFirst === firstName)) return true;
      // Nickname check: any nickname's first name matches EOD's first name
      if (kFirst && nickFirstNames.includes(kFirst)) return true;
      return false;
    }

    // 3 buckets: current period, previous period, weekly sparkline (8 weeks).
    const cur = emptyWeek();
    const prev = emptyWeek();
    const perWeek = weeks.map(() => emptyWeek());

    // EOD-driven aggregation — activity only (booked/showed/no-shows/
    // cancelled). Cash + closed-count + contracted are intentionally
    // skipped here; they come from t06 below so they don't lag a day
    // when a closer's EOD hasn't been filed yet.
    for (const r of (eodRows ?? [])) {
      const k = normCloserKey(r.closer_name as string);
      if (!nameMatches(k)) continue;

      const d = r.date as string;
      // eodBooked()/eodShows() correct the new emoji-EOD format's blank
      // "Booked"/"Showed" boxes by reconstructing from the day's resolved load.
      // See src/lib/sales/eodShows.ts.
      const booked      = eodBooked(r);
      const showed      = eodShows(r);
      const noShows     = Number(r.no_shows ?? 0);
      const cancelled   = Number(r.calls_cancelled ?? 0);

      // Current period
      if (d >= currentFromIso && d <= currentToIso) {
        cur.booked += booked; cur.showed += showed; cur.noShows += noShows;
        cur.cancelled += cancelled;
      }
      // Previous period
      if (d >= previousFromIso && d <= previousToIso) {
        prev.booked += booked; prev.showed += showed; prev.noShows += noShows;
        prev.cancelled += cancelled;
      }
      // Sparkline weekly bucket
      const idx = weeks.findIndex(w => d >= isoDate(w.start) && d <= isoDate(w.end));
      if (idx >= 0) {
        const w = perWeek[idx];
        w.booked += booked; w.showed += showed; w.noShows += noShows;
        w.cancelled += cancelled;
      }
    }

    // t06-driven aggregation — deal results (closed-count, cash,
    // contracted). One deal row = one close, real-time from Slack
    // #new-clients channel. Pat 2026-05-20: this is the canonical
    // source of truth for deal money; EOD is just self-report.
    for (const r of (dealRows ?? [])) {
      const k = normCloserKey(r.closer as string);
      if (!nameMatches(k)) continue;

      const d = r.date_closed as string;
      const cash       = Number(r.cash_collected ?? 0);
      const contracted = Number(r.contracted_revenue ?? 0);

      // Current period
      if (d >= currentFromIso && d <= currentToIso) {
        cur.closed += 1;
        cur.cashCollected += cash;
        cur.contractedRevenue += contracted;
      }
      // Previous period
      if (d >= previousFromIso && d <= previousToIso) {
        prev.closed += 1;
        prev.cashCollected += cash;
        prev.contractedRevenue += contracted;
      }
      // Sparkline
      const idx = weeks.findIndex(w => d >= isoDate(w.start) && d <= isoDate(w.end));
      if (idx >= 0) {
        const w = perWeek[idx];
        w.closed += 1;
        w.cashCollected += cash;
        w.contractedRevenue += contracted;
      }
    }
    // Each sparkline bucket is a Mon-Sun week = 5 business days.
    const finalizedSparkline = perWeek.map(w => finalize(w, 5));

    const hot = hotListByCloser.get(email) ?? { in_flight: 0, closed: 0 };
    const coach = coachingByCloser.get(email);

    // Bucket phone-setter EOD rows for this person. Match by the same
    // first-name reciprocal logic so "Jay" emails pick up "Jay Gicquel".
    let setter_current: SetterStats | null = null;
    let setter_previous: SetterStats | null = null;
    if (profile.role === 'setter') {
      const curS = emptySetter();
      const prevS = emptySetter();
      for (const r of setterEodRows) {
        const k = normCloserKey(r.setter_name as string);
        if (!nameMatches(k)) continue;
        const d = r.date as string;
        const bucket = (d >= currentFromIso && d <= currentToIso) ? curS
                     : (d >= previousFromIso && d <= previousToIso) ? prevS
                     : null;
        if (!bucket) continue;
        bucket.dials                += Number(r.dials ?? 0);
        bucket.connections          += Number(r.connections ?? 0);
        bucket.conversations        += Number(r.conversations ?? 0);
        bucket.quality_conversations += Number(r.quality_conversations ?? 0);
        bucket.talk_time_minutes    += Number(r.talk_time_minutes ?? 0);
        bucket.appointments_set     += Number(r.appointments_set ?? 0);
        bucket.sets_showed          += Number(r.sets_showed ?? 0);
        bucket.appointments_triaged += Number(r.appointments_triaged ?? 0);
        bucket.triages_booked       += Number(r.triages_booked ?? 0);
        bucket.triages_dqd          += Number(r.triages_dqd ?? 0);
        bucket.deals_closed_ht      += Number(r.deals_closed_ht ?? 0);
        bucket.deals_closed_lt      += Number(r.deals_closed_lt ?? 0);
        bucket.cash_collected_sets  += Number(r.cash_collected_sets ?? 0);
        bucket.cash_collected_triages += Number(r.cash_collected_triages ?? 0);
        bucket.low_ticket_cash_collected += Number(r.low_ticket_cash_collected ?? 0);
      }
      setter_current = finalizeSetter(curS);
      setter_previous = finalizeSetter(prevS);
    }

    // Business days in the current + previous period — drives capacity %.
    const currentBusinessDays = countBusinessDays(currentFromIso, currentToIso);
    const previousBusinessDays = countBusinessDays(previousFromIso, isoDate(previousTo));
    return {
      profile,
      current:  finalize(cur, currentBusinessDays),
      previous: finalize(prev, previousBusinessDays),
      cash_sparkline: finalizedSparkline.map(w => w.cashCollected),
      hot_list_in_flight: hot.in_flight,
      hot_list_closed: hot.closed,
      coaching_avg_score: coach && coach.n > 0 ? Math.round(coach.sum / coach.n) : null,
      setter_current,
      setter_previous,
    };
  });

  // 7. Team totals — sum across all closer blocks. Capacity at team level
  // = total booked / (8 × business_days × number_of_closers), so we
  // multiply business_days by the count of closer blocks.
  const sumK = (arr: WeekTotals[], k: keyof WeekTotals) => arr.reduce((s, w) => s + (w[k] || 0), 0);
  const teamCurr = blocks.map(b => b.current);
  const teamPrev = blocks.map(b => b.previous);
  const closerCount = Math.max(1, blocks.filter(b => b.profile.role === 'closer').length);
  const teamCurrentBizDays = countBusinessDays(currentFromIso, currentToIso) * closerCount;
  const teamPreviousBizDays = countBusinessDays(previousFromIso, isoDate(previousTo)) * closerCount;
  const team_totals = {
    current: finalize({
      booked:            sumK(teamCurr, 'booked'),
      showed:            sumK(teamCurr, 'showed'),
      noShows:           sumK(teamCurr, 'noShows'),
      cancelled:         sumK(teamCurr, 'cancelled'),
      closed:            sumK(teamCurr, 'closed'),
      cashCollected:     sumK(teamCurr, 'cashCollected'),
      contractedRevenue: sumK(teamCurr, 'contractedRevenue'),
      showRate: 0, cancelRate: 0, closeRate: 0, cashPerCall: 0, upfrontCashPct: 0, capacityPct: 0,
    }, teamCurrentBizDays),
    previous: finalize({
      booked:            sumK(teamPrev, 'booked'),
      showed:            sumK(teamPrev, 'showed'),
      noShows:           sumK(teamPrev, 'noShows'),
      cancelled:         sumK(teamPrev, 'cancelled'),
      closed:            sumK(teamPrev, 'closed'),
      cashCollected:     sumK(teamPrev, 'cashCollected'),
      contractedRevenue: sumK(teamPrev, 'contractedRevenue'),
      showRate: 0, cancelRate: 0, closeRate: 0, cashPerCall: 0, upfrontCashPct: 0, capacityPct: 0,
    }, teamPreviousBizDays),
  };

  return NextResponse.json({
    // Surface the actual ranges used so the UI can render
    // "Showing: May 1 – May 15 vs Apr 16 – Apr 30" if it wants.
    range: { from: currentFromIso, to: currentToIso, prev_from: previousFromIso, prev_to: previousToIso },
    // Legacy week_start/week_end kept for backward-compat readers.
    week_start: isoDate(thisMonday),
    week_end: isoDate(addDays(thisMonday, 6)),
    team_totals,
    closers: blocks,
    profile_schema_missing,
    coaching_schema_missing,
  });
}
