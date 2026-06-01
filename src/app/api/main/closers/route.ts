import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { timeframeFromSearchParams } from '@/lib/timeframe';
import type { CloserLeaderboardRow } from '@/lib/reports/main';
import { eodShows, eodBooked } from '@/lib/sales/eodShows';

// Always fetch fresh — the leaderboard reads t05 EODs + t06 deals which change
// constantly. Without this, Vercel was serving cached responses indefinitely
// and code changes (e.g. Casey/Casey Morgan merge) didn't appear live.
export const dynamic = 'force-dynamic';

/**
 * GET /api/main/closers — combined Closer + CSM leaderboard for Main Dashboard.
 *
 * Closers (sales reps): activity counts from t05_eod_reports
 *   (booked / shown / no_shows / cancelled / closed) + per-deal_type
 *   cash/contracted from t06_deals_closed. Show% uses (shown + no_shows
 *   + cancelled) as denominator so it penalizes both flake types.
 *
 * CSMs (account managers, e.g. Quinn Harper, Avery Sloane): only
 *   show cash + contracted + # upsells. They don't own pipeline activity, so
 *   booked/showed/closed counts are skipped on the UI side.
 *
 * Role inference: anyone in CSM_NAMES is tagged 'csm'; everyone else is 'closer'.
 */

// Fallback CSM names — only consulted when the person isn't in t90_team_roster.
// The roster (role='account_manager') is the canonical source of truth.
const CSM_NAMES_FALLBACK = new Set<string>([
  'quinn harper',
  'avery sloane',
]);

// Closer capacity baseline — 8 calls/day, Mon–Fri. Capacity% =
// booked / (businessDays × 8). Used on the main-dashboard leaderboard to
// signal "this closer is maxed out, hire more" vs "pipeline collapsing."
const CALLS_PER_DAY_AT_FULL_CAPACITY = 8;
function countBusinessDays(fromIso: string, toIso: string): number {
  const start = new Date(fromIso + 'T12:00:00Z');
  const end = new Date(toIso + 'T12:00:00Z');
  let n = 0;
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) n += 1;
  }
  return Math.max(1, n);
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const window = timeframeFromSearchParams(url.searchParams);
  const businessDays = countBusinessDays(window.from, window.to);
  const capacityDenom = businessDays * CALLS_PER_DAY_AT_FULL_CAPACITY;

  const supa = await getServerSupabaseAsync();
  if (!supa) {
    return NextResponse.json({ rows: [], window, configured: false });
  }

  // Pull the roster — it's the canonical source for both:
  //   1. Name canonicalisation (collapses "Casey" + "Casey Morgan" → one row,
  //      and "Quinn Harper" + "Quinn" → one row)
  //   2. Role assignment (account_manager → csm, everything else → closer)
  // If two roster members share a first name we drop that mapping entirely
  // to avoid wrong merges.
  const { data: roster } = await supa
    .from('t90_team_roster')
    .select('name, role, active')
    .eq('active', true);

  type RosterEntry = { name: string; role: 'closer' | 'csm' | 'setter' | 'founder' };
  const firstWord = (s: string) => s.trim().toLowerCase().split(/\s+/)[0] || '';
  const mapRole = (r: string | null): RosterEntry['role'] =>
    r === 'account_manager' ? 'csm' : r === 'setter' ? 'setter' : r === 'founder' ? 'founder' : 'closer';

  // Pat 2026-05-10: founder recognition. Pat Donovan closes deals
  // himself occasionally; without this special-case his t06 rows get
  // filtered out (he's not on the closer roster). Tag him so they surface
  // in a Founder section without contaminating the closer leaderboard.
  const FOUNDER_NAMES = new Set(['pat donovan']);

  const firstToEntry = new Map<string, RosterEntry>();
  const ambiguousFirst = new Set<string>();
  for (const r of (roster ?? []) as Array<{ name: string | null; role: string | null }>) {
    const full = (r.name ?? '').trim();
    if (!full) continue;
    const fn = firstWord(full);
    if (!fn) continue;
    const role = mapRole(r.role);
    if (firstToEntry.has(fn) && firstToEntry.get(fn)!.name !== full) {
      ambiguousFirst.add(fn);
    } else {
      firstToEntry.set(fn, { name: full, role });
    }
  }
  for (const fn of ambiguousFirst) firstToEntry.delete(fn);

  // Resolve an incoming closer name → canonical roster name (or fall back to
  // raw input). e.g. EODs say "Casey", deals say "Casey Morgan" → both
  // resolve to roster's "Casey Morgan" and merge into one leaderboard row.
  const canon = (raw: string | null | undefined): string => {
    const s = (raw ?? '').trim();
    if (!s) return '';
    return firstToEntry.get(firstWord(s))?.name ?? s;
  };

  const roleFor = (canonicalName: string): RosterEntry['role'] => {
    if (FOUNDER_NAMES.has(canonicalName.toLowerCase())) return 'founder';
    const entry = firstToEntry.get(firstWord(canonicalName));
    if (entry) return entry.role;
    return CSM_NAMES_FALLBACK.has(canonicalName.toLowerCase()) ? 'csm' : 'closer';
  };

  // PostgREST hard-caps a single response at 1000 rows. Page through the
  // EOD table so longer windows don't silently truncate.
  type EodRow = {
    closer_name: string | null;
    calls_booked: number | null;
    calls_shown: number | null;
    calls_closed: number | null;
    no_shows: number | null;
    calls_cancelled: number | null;
    offers_given: number | null;
    cash_collected: number | string | null;
    contracted_revenue: number | string | null;
    date: string | null;
  };
  const PAGE = 1000;
  const eodRows: EodRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supa
      .from('t05_eod_reports')
      .select('closer_name, calls_booked, calls_shown, calls_closed, no_shows, calls_cancelled, offers_given, cash_collected, contracted_revenue, date')
      .gte('date', window.from)
      .lte('date', window.to)
      .range(offset, offset + PAGE - 1);
    if (error) {
      return NextResponse.json({ error: error.message, window }, { status: 502 });
    }
    const batch = (data ?? []) as EodRow[];
    eodRows.push(...batch);
    if (batch.length < PAGE) break;
  }

  const dealsRes = await supa
    .from('t06_deals_closed')
    .select('closer, cash_collected, contracted_revenue, deal_type, date_closed')
    .gte('date_closed', window.from)
    .lte('date_closed', window.to)
    .limit(5000);

  if (dealsRes.error) {
    return NextResponse.json({ error: dealsRes.error.message, window }, { status: 502 });
  }

  // Pat 2026-05-17: CSM renewals/upsells live in t23 (parsed from
  // the CSM Slack channel YOUR_SLACK_CHANNEL_ID). t06_deals_closed only sees the
  // #new-clients channel, so without this merge the CSMs appear at
  // 1/0 upsells on the main dashboard while /week shows 3/1 — same
  // people, same window, different source. This brings the main dash
  // in line with /week, which Pat flagged today.
  // Falls back gracefully if migration 0067 isn't applied (RPC error
  // → empty data).
  const t23Res = await supa
    .from('t23_csm_renewals_upsells')
    .select('csm_name, deal_type, cash_collected, contracted_revenue, date')
    .gte('date', window.from)
    .lte('date', window.to)
    .limit(5000)
    .then(
      (r) => r,
      () => ({ data: [] as Array<Record<string, unknown>>, error: null }),
    );

  const byKey = new Map<string, CloserLeaderboardRow>();
  const ensure = (name: string): CloserLeaderboardRow => {
    const key = name.trim();
    let r = byKey.get(key);
    if (!r) {
      // Map roster role → leaderboard role:
      //   account_manager → csm
      //   setter          → setter (their own section, e.g. Jesse Park
      //                     the Instagram DM setter)
      //   closer / unknown → closer
      const rosterRole = roleFor(key);
      r = {
        closer: key,
        role: rosterRole, // 'closer' | 'csm' | 'setter'
        booked: 0,
        showed: 0,
        noShows: 0,
        cancelled: 0,
        closed: 0,
        showPct: 0,
        cancelPct: 0,
        closePct: 0,
        cash: 0,
        contracted: 0,
        newDeals: 0,
        renewals: 0,
        upsells: 0,
        cashPerCall: 0,
        capacityPct: 0,
      };
      byKey.set(key, r);
    }
    return r;
  };

  // EOD activity counts + cash/contracted — Pat 2026-05-07: cash and
  // contracted come from t05 EODs (the rep's own self-report), NOT t06
  // deals_closed. Reason: t06 is fed by the #new-clients Slack worker
  // which has lag + matching gaps, while EODs are filled in daily and
  // include cash that hasn't yet flowed through Whop/Fanbasis. The
  // leaderboard now matches what the rep sees in their EOD form.
  // Meaningful for closers AND setters; skip CSMs.
  //
  // Track EOD-reported contracted separately so the t06 fallback below
  // can authoritatively replace t06 numbers WHEN AND ONLY WHEN the EOD
  // form starts capturing contracted. Today every t05 row writes 0 so
  // this map is empty in practice — but encoding the rule now means
  // there's no double-count the day the EOD form gets that field.
  const eodContractedByCloser = new Map<string, number>();
  for (const e of eodRows) {
    const name = canon(e.closer_name);
    if (!name) continue;
    const row = ensure(name);
    if (row.role === 'csm') continue;
    // eodBooked()/eodShows() correct the new emoji-EOD format's blank
    // "Booked"/"Showed" boxes by reconstructing from the day's resolved load.
    // See src/lib/sales/eodShows.ts.
    row.booked += eodBooked(e);
    row.showed += eodShows(e);
    row.noShows += Number(e.no_shows) || 0;
    row.cancelled += Number(e.calls_cancelled) || 0;
    row.closed += Number(e.calls_closed) || 0;
    row.cash += Number(e.cash_collected) || 0;
    const eodContracted = Number(e.contracted_revenue) || 0;
    row.contracted += eodContracted;
    eodContractedByCloser.set(name, (eodContractedByCloser.get(name) ?? 0) + eodContracted);
  }

  // t06_deals_closed — used for (a) deal_type counts (EODs don't carry
  // deal_type) and (b) contracted-revenue fallback. Cash stays EOD-only
  // because EODs are filled in daily (low lag) and t06 has ingest gaps;
  // contracted falls back to t06 ONLY when EOD didn't report any for
  // that closer in this window. This prevents double-counting when the
  // EOD form eventually captures contracted alongside t06's Slack feed.
  for (const d of dealsRes.data ?? []) {
    const name = canon(d.closer);
    if (!name) continue;
    const row = ensure(name);
    if ((eodContractedByCloser.get(name) ?? 0) === 0) {
      row.contracted += Number(d.contracted_revenue) || 0;
    }
    const dtype = String(d.deal_type ?? '').toLowerCase();
    if (dtype === 'new') row.newDeals += 1;
    else if (dtype === 'renewal') row.renewals += 1;
    else if (dtype === 'upsell' || dtype === 'upgrade') row.upsells += 1;
  }

  // Pat 2026-05-17: merge t23 CSM Slack-channel data. Each row is
  // one renewal/upsell/upgrade post in YOUR_SLACK_CHANNEL_ID. Use canon() with the
  // csm_name so name normalization matches the closer leaderboard rows.
  // Same fields as t06: deal_type increments the upsells/renewals
  // counter, cash + contracted accumulate.
  type T23Row = { csm_name: string | null; deal_type: string | null; cash_collected: number | string | null; contracted_revenue: number | string | null };
  for (const r of (t23Res.data ?? []) as T23Row[]) {
    const name = canon(r.csm_name);
    if (!name) continue;
    const row = ensure(name);
    row.cash += Number(r.cash_collected) || 0;
    row.contracted += Number(r.contracted_revenue) || 0;
    const dtype = String(r.deal_type ?? '').toLowerCase();
    if (dtype === 'renewal') row.renewals += 1;
    else if (dtype === 'upsell' || dtype === 'upgrade') row.upsells += 1;
  }

  for (const r of byKey.values()) {
    // Show% = shown / (shown + no_shows). Pat 2026-05-07: the prior
    // formula `shown / (booked − cancelled)` produced impossible
    // percentages (Riley 250%) on short windows. Reason: shown counts
    // calls that LANDED in this window regardless of when they were
    // booked, while booked only counts NEW bookings in the window — a
    // structural timing mismatch. The new denominator is
    // "calls-that-actually-resolved-in-the-window" (shown + no-shows),
    // which keeps the rate bounded to [0, 100%] and matches the
    // intuitive question: "of the calls scheduled to land this week,
    // what % showed up". Cancellations stay excluded per the prior
    // 2026-04-30 note (protected calls that never had a chance to show).
    const resolvedCalls = r.showed + r.noShows;
    r.showPct = resolvedCalls > 0 ? (r.showed / resolvedCalls) * 100 : 0;
    r.cancelPct = r.booked > 0 ? (r.cancelled / r.booked) * 100 : 0;
    r.closePct = r.showed > 0 ? (r.closed / r.showed) * 100 : 0;
    // Cash Per Call = total cash / total demos shown. Pat 2026-04-30:
    // "the number one indicator of who our best closer is — for every
    // showed call, how much money do they generate." Round to nearest $.
    r.cashPerCall = r.showed > 0 ? Math.round(r.cash / r.showed) : 0;
    // Capacity is closer-only; setters/CSMs/founders show 0 → '—' in UI.
    r.capacityPct = r.role === 'closer' ? Math.round((r.booked / capacityDenom) * 100) : 0;
  }

  // Pat 2026-04-30: filter to roster-confirmed names ONLY. Without
  // this, anyone listed as `closer` on a t06 deal (e.g. "Pat Donovan"
  // for deals he closed himself, or other non-roster names) bleeds into
  // the leaderboard with $0/call and gets flagged as "dropping the ball."
  // Roster is the authoritative list of who's a real rep.
  // CSM_NAMES_FALLBACK is also accepted so CSMs don't drop if
  // they're missing from the roster table.
  const rows = Array.from(byKey.values())
    .filter((r) => {
      const fn = firstWord(r.closer);
      if (firstToEntry.has(fn)) return true;
      if (CSM_NAMES_FALLBACK.has(r.closer.toLowerCase())) return true;
      // Founders (Pat Donovan) — keep so the UI can render a
      // dedicated section. Without this they'd silently disappear.
      if (FOUNDER_NAMES.has(r.closer.toLowerCase())) return true;
      return false;
    })
    .sort((a, b) => {
      if (b.cash !== a.cash) return b.cash - a.cash;
      if (b.contracted !== a.contracted) return b.contracted - a.contracted;
      if (b.closed !== a.closed) return b.closed - a.closed;
      return a.closer.localeCompare(b.closer);
    });
  return NextResponse.json({ rows, window, configured: true });
}
