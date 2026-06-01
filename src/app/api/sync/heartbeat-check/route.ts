/**
 * Diagnostic — reads the t91_monitor_state heartbeat I wrote into the
 * bookings sync, plus the 5 most-recently-updated t03 rows. Lets us
 * confirm definitively which version of the bookings code is executing
 * on Vercel without relying on response shape (runSync strips fields).
 */
import { NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'no supabase' }, { status: 500 });

  const { data: hb } = await sb
    .from('t91_monitor_state')
    .select('table_name, last_status, last_check, last_age_min')
    .eq('table_name', 'sync:bookings:debug')
    .maybeSingle();

  const { data: recentRows } = await sb
    .from('t03_bookings')
    .select('id, email, event_name, offer, calendar, date_booked_for, updated_at')
    .order('updated_at', { ascending: false })
    .limit(5);

  return NextResponse.json({
    heartbeat: hb,
    most_recent_t03_rows: recentRows,
  });
}
