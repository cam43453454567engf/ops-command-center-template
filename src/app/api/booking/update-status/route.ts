import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * POST /api/booking/update-status
 * Body: { id: string, status: <see ALLOWED> }
 *
 * Updates t03_bookings.status for the row clicked in the Unlogged Calls
 * (Needs Review) Daily Review Queue tab. Persists to Supabase so the row
 * drops out of the queue immediately.
 *
 * Pat 2026-05-18: added the two granular cancellation values so
 * funnel analysis can separate self-cancels (lead pulled out) from
 * internal cancels (we disqualified them). Legacy plain 'Cancelled'
 * still accepted for back-compat.
 */

const ALLOWED = new Set([
  'Showed',
  'No Showed',
  'Rescheduled',
  'Cancelled',
  'Cancelled (by invitee)',  // self-cancelled — lead pulled the plug
  'Cancelled (by team)',     // internal cancel — we disqualified them
  // Pat 2026-05-18: for bookings that aren't sales leads at all (test
  // bookings, mis-routed onboarding, internal sync calls that slipped through
  // the offer filter). Stamped here instead of deleted so we keep an audit
  // trail and won't re-import them on the next sync.
  'Removed (not a lead)',
]);

export async function POST(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) {
    return NextResponse.json({ ok: false, error: 'supabase not configured' }, { status: 500 });
  }

  let body: { id?: string; status?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid json' }, { status: 400 });
  }

  const id = body.id?.trim();
  const status = body.status?.trim();
  if (!id) return NextResponse.json({ ok: false, error: 'id required' }, { status: 400 });
  if (!status || !ALLOWED.has(status)) {
    return NextResponse.json(
      { ok: false, error: `status must be one of: ${Array.from(ALLOWED).join(', ')}` },
      { status: 400 }
    );
  }

  // Pat 2026-05-22: prefix with `MANUAL_LOCK` so the hourly enrich
  // cron respects this ruling. Without it, enrich runs every :05, finds
  // no signal (rows are in needs-review BECAUSE no signal exists), falls
  // through to "Needs Review", and overwrites the team's choice — same
  // bug that was hitting the public share link. Format mirrors the
  // public-share POST so the audit trail is uniform.
  const { data, error } = await supa
    .from('t03_bookings')
    .update({
      status,
      call_outcome_details: `MANUAL_LOCK: ${status} — set via Daily Review Queue at ${new Date().toISOString()}`,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('id, status')
    .single();

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, row: data });
}
