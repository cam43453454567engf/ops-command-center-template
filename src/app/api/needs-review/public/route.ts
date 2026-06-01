/**
 * Public, token-scoped needs-review queue for closers.
 *
 * GET  /api/needs-review/public?token=<closer-token>
 *   → returns past Calendly bookings assigned to that closer where
 *     status='Needs Review'. Closer-scoped tokens see only their own
 *     leads; manager-scoped tokens see all.
 *
 * POST /api/needs-review/public
 *   body: { token, booking_id, status }
 *   → updates t03_bookings.status. Validates token + checks the
 *     booking belongs to that closer (defense in depth).
 *
 * Pat 2026-05-18: built so closers can self-serve the classification
 * queue from a shareable URL — no dashboard login, mobile-friendly via
 * Slack/SMS share. Same write path as the internal /ai-funnel buttons.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';

export const dynamic = 'force-dynamic';

type BookingRow = {
  id: string;
  date_booked_for: string;
  name: string | null;
  email: string;
  closer_assigned: string | null;
  calendar: string | null;
  event_name: string | null;
  offer: string | null;
  status: string | null;
  calendly_event_url: string | null;
};

// Pat 2026-05-18: two flavours of cancellation — self-cancelled
// (lead cancelled) vs internal-cancelled (we cancelled them, usually
// because they were unqualified). Both reduce show-rate but matter
// differently for funnel analysis: invitee cancels reflect lead
// quality, team cancels reflect filtering rigor.
//
// Legacy 'Cancelled' still accepted for back-compat with any callers
// that haven't migrated to the granular values.
const VALID_STATUSES = new Set([
  'Showed',
  'No Showed',
  'Rescheduled',
  'Cancelled',
  'Cancelled (by invitee)',  // self-cancelled — lead pulled the plug
  'Cancelled (by team)',     // internal cancel — we removed them
  // Pat 2026-05-18: for bookings that aren't sales leads at all (test
  // bookings, mis-routed onboarding, internal sync calls that slipped through
  // the offer filter). Stamped here instead of deleted so we keep an audit
  // trail and won't re-import them on the next sync.
  'Removed (not a lead)',
]);

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get('token');
  const resolved = await resolveShareTokenFull(token);
  if (!resolved) {
    return NextResponse.json({ error: 'invalid_token' }, { status: 401 });
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const nowIso = new Date().toISOString();

  // Pat 2026-05-18: gate the queue on t03b_calendly_offer_map — the
  // single source of truth for which Calendly calendars count as sales.
  // Filtering on t03_bookings.offer alone leaks legacy rows where the
  // offer was set by an old heuristic (e.g. "Coffee Catch Up w/ Pat"
  // tagged 'AI Installation' before the strict-allowlist sync landed).
  // Joining against the offer map means the map drives both sync (write)
  // and review (read), and changes to the map flow through without a
  // code deploy.
  const SALES_OFFERS = ['AI Installation', 'Pro Plan', 'Mastermind'];
  const { data: offerMap, error: mapErr } = await sb
    .from('t03b_calendly_offer_map')
    .select('event_name')
    .eq('active', true)
    .in('offer', SALES_OFFERS);
  if (mapErr) return NextResponse.json({ error: mapErr.message }, { status: 500 });
  const allowedEventNames = (offerMap ?? []).map((r: { event_name: string }) => r.event_name);
  if (allowedEventNames.length === 0) {
    // Defensive — if the map is empty (cold start, bad migration), return
    // nothing rather than the whole table.
    return NextResponse.json({
      scope: resolved.scope,
      closer_email: resolved.scope === 'closer' ? resolved.closer_email : null,
      rows: [],
    });
  }

  // Build the query — manager scope sees everything, closer scope is
  // filtered to their assigned bookings.
  //
  // Pat 2026-05-18: backlog floor of 2026-05-01. Pre-May rows are
  // historical noise the team isn't going to retroactively classify —
  // keeping the share link focused on recent calls (where memory's
  // fresh and outcomes are recoverable) avoids drowning the closer in
  // 4+ months of old bookings.
  const BACKLOG_FLOOR = '2026-05-01';

  let q = sb
    .from('t03_bookings')
    .select('id, date_booked_for, name, email, closer_assigned, calendar, event_name, offer, status, calendly_event_url')
    .eq('status', 'Needs Review')
    .in('event_name', allowedEventNames)
    .gte('date_booked_for', BACKLOG_FLOOR)
    .lt('date_booked_for', nowIso)
    .order('date_booked_for', { ascending: false })
    .limit(200);
  if (resolved.scope === 'closer') {
    q = q.eq('closer_assigned', resolved.closer_email);
  }

  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({
    scope: resolved.scope,
    closer_email: resolved.scope === 'closer' ? resolved.closer_email : null,
    rows: (data ?? []) as BookingRow[],
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { token?: string; booking_id?: string; status?: string } | null;
  const token = body?.token;
  const bookingId = body?.booking_id;
  const status = body?.status;

  if (!bookingId || !status) {
    return NextResponse.json({ error: 'booking_id and status required' }, { status: 400 });
  }
  if (!VALID_STATUSES.has(status)) {
    return NextResponse.json({ error: `status must be one of ${Array.from(VALID_STATUSES).join(', ')}` }, { status: 400 });
  }

  const resolved = await resolveShareTokenFull(token);
  if (!resolved) return NextResponse.json({ error: 'invalid_token' }, { status: 401 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Defense in depth — closer-scope tokens can only update their own
  // bookings. Fetch the row first and verify ownership before writing.
  if (resolved.scope === 'closer') {
    const { data: existing, error: lookupErr } = await sb
      .from('t03_bookings')
      .select('id, closer_assigned, status')
      .eq('id', bookingId)
      .maybeSingle();
    if (lookupErr) return NextResponse.json({ error: lookupErr.message }, { status: 500 });
    if (!existing) return NextResponse.json({ error: 'booking_not_found' }, { status: 404 });
    const rowCloser = (existing as { closer_assigned?: string | null }).closer_assigned;
    if ((rowCloser ?? '').toLowerCase().trim() !== resolved.closer_email) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
  }

  // Pat 2026-05-22: prefix with `MANUAL_LOCK` so the hourly enrich
  // cron (/api/sync/bookings/enrich) respects this manual ruling. The
  // enrich job's lock check is `call_outcome_details.startsWith('MANUAL_LOCK')`
  // — without the prefix, enrich saw the team's submission, found no
  // Grain / Slack / GHL signal, fell through to "Needs Review", and
  // overwrote the closer's choice within the hour (also clearing
  // call_outcome_details, destroying the audit trail). Adding the prefix
  // bolts the row down and preserves who-set-what-from-where.
  const { error: updErr } = await sb
    .from('t03_bookings')
    .update({
      status,
      call_outcome_details: `MANUAL_LOCK: ${status} — set via public share link at ${new Date().toISOString()}`,
      updated_at: new Date().toISOString(),
    })
    .eq('id', bookingId);
  if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 });

  return NextResponse.json({ ok: true, booking_id: bookingId, status });
}
