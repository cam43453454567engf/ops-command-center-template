/**
 * /api/admin/unmapped-calendars
 *
 * Backs the /admin/unmapped-calendars page. Lists Calendly event_names
 * the bookings sync has seen but doesn't know how to map to an offer,
 * and lets the admin map each to an offer (which inserts a row into
 * t03b_calendly_offer_map).
 *
 *   GET    → { rows: [{ event_name, last_seen_at, occurrences, ignored }] }
 *   POST   { event_name, offer }   → maps the event to an offer
 *                                     (insert into t03b + clear from t03a)
 *   DELETE ?event_name=…           → marks as ignored=true
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { data: unmapped, error } = await sb
    .from('t03a_unmapped_calendly_events')
    .select('event_name, first_seen_at, last_seen_at, occurrences, ignored, sample_event_uri, notes')
    .order('last_seen_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const { data: mapped } = await sb
    .from('t03b_calendly_offer_map')
    .select('event_name, offer, active')
    .order('event_name', { ascending: true });

  return NextResponse.json({
    unmapped: unmapped ?? [],
    mapped: mapped ?? [],
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { event_name?: string; offer?: string } | null;
  const event_name = (body?.event_name ?? '').trim();
  const offer = (body?.offer ?? '').trim();
  if (!event_name || !offer) {
    return NextResponse.json({ error: 'event_name and offer required' }, { status: 400 });
  }

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // Insert / activate the mapping
  const { error: upErr } = await sb
    .from('t03b_calendly_offer_map')
    .upsert(
      { event_name, offer, active: true, created_by: 'admin-ui', updated_at: new Date().toISOString() },
      { onConflict: 'event_name' },
    );
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });

  // Mark the unmapped audit row as reviewed (don't delete — keeps history)
  await sb
    .from('t03a_unmapped_calendly_events')
    .update({ reviewed_at: new Date().toISOString(), reviewed_by: 'admin-ui', notes: `mapped to offer=${offer}`, ignored: true })
    .eq('event_name', event_name);

  // Backfill: tag any existing t03_bookings rows that already have this
  // event_name but no offer. This catches rows synced after the sync
  // rewrite but before the admin mapped them.
  const { error: backfillErr } = await sb
    .from('t03_bookings')
    .update({ offer })
    .eq('event_name', event_name)
    .is('offer', null);
  if (backfillErr) {
    console.error('[admin/unmapped-calendars] backfill failed:', backfillErr);
  }

  return NextResponse.json({ ok: true, event_name, offer });
}

export async function DELETE(req: NextRequest) {
  const url = new URL(req.url);
  const event_name = url.searchParams.get('event_name');
  if (!event_name) return NextResponse.json({ error: 'event_name required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { error } = await sb
    .from('t03a_unmapped_calendly_events')
    .update({ ignored: true, reviewed_at: new Date().toISOString(), reviewed_by: 'admin-ui', notes: 'ignored — not a sales calendar' })
    .eq('event_name', event_name);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
