import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Calendly webhook receiver for the /typ thank-you page.
 *
 * Listens for invitee.created events, upserts the booking into typ_bookings
 * keyed by the invitee email. The /typ page later polls /api/typ/booking
 * by email to personalise the headline + Add-to-Calendar button.
 *
 * If CALENDLY_WEBHOOK_SIGNING_KEY is set in env, requests are HMAC-verified.
 * If unset, the route accepts unsigned requests (useful for local testing).
 */

function verifySignature(payload: string, header: string | null, signingKey: string): boolean {
  if (!header) return false;
  const parts = header.split(',').reduce<Record<string, string>>((acc, p) => {
    const [k, v] = p.split('=');
    if (k && v) acc[k.trim()] = v.trim();
    return acc;
  }, {});
  const t = parts['t'];
  const v1 = parts['v1'];
  if (!t || !v1) return false;

  const expected = crypto
    .createHmac('sha256', signingKey)
    .update(`${t}.${payload}`)
    .digest('hex');

  try {
    return crypto.timingSafeEqual(Buffer.from(v1, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  const body = await req.text();

  const signingKey = process.env.CALENDLY_WEBHOOK_SIGNING_KEY;
  if (signingKey) {
    const sig = req.headers.get('calendly-webhook-signature');
    if (!verifySignature(body, sig, signingKey)) {
      return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
    }
  }

  let evt: { event?: string; payload?: Record<string, unknown> };
  try {
    evt = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  // Only act on invitee.created. Other events (cancelled, rescheduled) we just ack.
  if (evt.event !== 'invitee.created') {
    return NextResponse.json({ ok: true, skipped: evt.event ?? 'unknown' });
  }

  const p = (evt.payload ?? {}) as Record<string, unknown>;
  const scheduled = (p.scheduled_event ?? {}) as Record<string, unknown>;

  const email = String(p.email ?? '').trim().toLowerCase();
  const startTime = String(scheduled.start_time ?? '').trim();
  if (!email || !startTime) {
    return NextResponse.json({ error: 'missing email or start_time' }, { status: 400 });
  }

  const supabase = await getServerSupabaseAsync();
  if (!supabase) {
    // Fail open in dev where Supabase isn't configured. Log so it's visible.
    console.warn('[calendly-webhook] Supabase not configured; skipping persist for', email);
    return NextResponse.json({ ok: true, persisted: false });
  }

  // Pull meeting location details (Zoom/Meet join URL, physical address,
  // etc.) so the typ-page Add-to-Calendar can build a complete event.
  const loc = scheduled.location;
  let locationType: string | null = null;
  let joinUrl: string | null = null;
  let locationText: string | null = null;
  if (loc && typeof loc === 'object') {
    const locObj = loc as Record<string, unknown>;
    if (locObj.type) locationType = String(locObj.type);
    if (locObj.join_url) joinUrl = String(locObj.join_url);
    if (locObj.location) locationText = String(locObj.location);
  } else if (typeof loc === 'string') {
    locationText = loc;
  }

  const row = {
    email,
    event_start_time: startTime,
    event_end_time: scheduled.end_time ? String(scheduled.end_time) : null,
    event_type_name: scheduled.name ? String(scheduled.name) : null,
    invitee_full_name: p.name ? String(p.name) : null,
    invitee_uri: p.uri ? String(p.uri) : null,
    scheduled_event_uri: scheduled.uri ? String(scheduled.uri) : null,
    location_type:    locationType,
    join_url:         joinUrl,
    location_text:    locationText,
    cancel_url:       p.cancel_url     ? String(p.cancel_url)     : null,
    reschedule_url:   p.reschedule_url ? String(p.reschedule_url) : null,
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from('typ_bookings')
    .upsert(row, { onConflict: 'email' });

  if (error) {
    console.error('[calendly-webhook] upsert error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, email });
}

// Health check + Calendly's webhook validation handshake (some integrations send a GET first).
export async function GET() {
  return NextResponse.json({ ok: true, route: 'calendly-webhook' });
}
