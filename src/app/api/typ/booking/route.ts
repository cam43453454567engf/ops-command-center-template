import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Public lookup endpoint used by the /typ thank-you page.
 *
 * Given an `email` query param, returns the latest Calendly booking we
 * have stored for that email (populated by /api/calendly/webhook).
 *
 * The endpoint is intentionally public (CORS *). Booking data is keyed by
 * email — whoever already knows the email can read its booking. There's
 * no auth or PII risk beyond that.
 */

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};

export function OPTIONS() {
  return new NextResponse(null, { headers: CORS });
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const email = (url.searchParams.get('email') ?? '').trim().toLowerCase();

  if (!email) {
    return NextResponse.json({ error: 'email query param required' }, { status: 400, headers: CORS });
  }

  const supabase = await getServerSupabaseAsync();
  if (!supabase) {
    return NextResponse.json({ error: 'supabase not configured' }, { status: 503, headers: CORS });
  }

  const { data, error } = await supabase
    .from('typ_bookings')
    .select('email, event_start_time, event_end_time, event_type_name, invitee_full_name, location_type, join_url, location_text, cancel_url, reschedule_url')
    .eq('email', email)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers: CORS });
  }
  if (!data) {
    return NextResponse.json({ found: false }, { headers: CORS });
  }
  return NextResponse.json({ found: true, ...data }, { headers: CORS });
}
