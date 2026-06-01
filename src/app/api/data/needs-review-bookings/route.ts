import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * GET /api/data/needs-review-bookings
 *
 * Returns t03_bookings rows where status='Needs Review' for the Daily Review
 * Queue. These are PAST bookings whose call status is genuinely unresolved —
 * the team needs to manually mark them as Showed / No Showed / Rescheduled /
 * Cancelled. Replaces the older lead-level "Unlogged Calls" bucket.
 *
 * Per Pat 2026-04-28: "We shouldn't have anybody under needs review //
 * we should have a status for every appointment that's in the past."
 *
 * Per Pat 2026-04-30: future bookings excluded — call hasn't happened
 * yet, so "Needs Review" isn't actionable until after the booking time.
 *
 * Constraints:
 *   - status = 'Needs Review'
 *   - date_booked_for >= 2026-04-01 (backlog floor)
 *   - date_booked_for <= now() (only past bookings — call already happened)
 *   - offer IN sales-relevant set (AI Installation / Pro Plan / Mastermind) so
 *     onboarding calls, internal meetings, test events etc. don't pollute
 *     the sales-review queue. Pat 2026-05-18: "Patient Generation and
 *     other non-sales calendars shouldn't be in the unlogged calls queue."
 */

interface NeedsReviewBooking {
  id: string;
  dateBookedFor: string;
  name: string | null;
  email: string | null;
  closer: string | null;
  offer: string | null;
  contactLink: string | null;
}

// Pat 2026-05-18: bumped from 2026-04-01 → 2026-05-01. The
// strict-allowlist sync (c85d031) backfilled events the old hardcoded
// sync was dropping. April rows are too stale for the team to
// retroactively remember what happened — keeping the queue focused on
// May+ where memory is fresh and outcomes are recoverable.
const BACKLOG_FLOOR = '2026-05-01';

// Pat 2026-05-18: the Daily Review Queue is for SALES bookings only.
// Gate on t03b_calendly_offer_map (active rows, sales offers) so the map
// is the single source of truth for which Calendly calendars count as
// sales. Filtering on t03_bookings.offer alone leaks legacy rows where
// the offer was populated by an old heuristic (e.g. "Coffee Catch Up w/
// Pat" tagged 'AI Installation' before the strict-allowlist sync).
const SALES_OFFERS = ['AI Installation', 'Pro Plan', 'Mastermind'];

export async function GET(_req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) {
    return NextResponse.json({ rows: [], configured: false });
  }

  // Resolve allowed event_names from the offer map up front.
  const { data: offerMap, error: mapErr } = await supa
    .from('t03b_calendly_offer_map')
    .select('event_name')
    .eq('active', true)
    .in('offer', SALES_OFFERS);
  if (mapErr) {
    return NextResponse.json({ rows: [], error: mapErr.message ?? 'offer_map_query_failed' }, { status: 502 });
  }
  const allowedEventNames = (offerMap ?? []).map((r: { event_name: string }) => r.event_name);
  if (allowedEventNames.length === 0) {
    return NextResponse.json({ rows: [], configured: true, count: 0 });
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await supa
    .from('t03_bookings')
    .select('id, date_booked_for, name, email, closer_assigned, offer, event_name, contact_link, status')
    .eq('status', 'Needs Review')
    .in('event_name', allowedEventNames)
    .gte('date_booked_for', BACKLOG_FLOOR)
    .lte('date_booked_for', nowIso)
    .order('date_booked_for', { ascending: false })
    .limit(500);

  if (error) {
    return NextResponse.json({ rows: [], error: error.message ?? 'query_failed' }, { status: 502 });
  }

  const rows: NeedsReviewBooking[] = (data ?? []).map((r: any) => ({
    id: r.id,
    dateBookedFor: r.date_booked_for,
    name: r.name ?? null,
    email: r.email ?? null,
    closer: r.closer_assigned ?? null,
    offer: r.offer ?? null,
    contactLink: r.contact_link ?? null,
  }));

  return NextResponse.json({ rows, configured: true, count: rows.length });
}
