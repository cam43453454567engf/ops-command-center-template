// AI Funnel — onboarding call status overrides.
//
// Pat 2026-05-12: t04_call_recordings (Fathom-synced) auto-detects
// onboarding attendance, but sometimes the recording is missing or
// delayed. When the system can't tell whether a Calendly onboarding
// booking was attended, it defaults to 'Needs Review' and surfaces in
// the drill panel where Pat clicks Showed / No Showed / Cancelled /
// Rescheduled to manually classify.
//
// Storage (t16_overrides):
//   table_name = 'onboarding_status'
//   row_id     = Calendly event_uri (uniquely identifies the meeting)
//   field      = 'manual_status'
//   corrected  = 'Showed' | 'No Showed' | 'Cancelled' | 'Rescheduled'
//
// API:
//   POST   { event_uri, status }    → upsert override
//   DELETE ?event_uri=…             → clear override (revert to auto-detected)

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const TABLE = 'onboarding_status';
const FIELD = 'manual_status';
const VALID = new Set(['Showed', 'No Showed', 'Cancelled', 'Rescheduled']);

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as
    | { event_uri?: string; status?: string }
    | null;
  if (!body?.event_uri) {
    return NextResponse.json({ error: 'event_uri required' }, { status: 400 });
  }
  if (!body.status || !VALID.has(body.status)) {
    return NextResponse.json(
      { error: "status must be 'Showed' | 'No Showed' | 'Cancelled' | 'Rescheduled'" },
      { status: 400 },
    );
  }
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const now = new Date().toISOString();
  const { error } = await sb
    .from('t16_overrides')
    .upsert(
      {
        table_name: TABLE,
        row_id: body.event_uri,
        field: FIELD,
        corrected: body.status,
        reason: `Manual onboarding status set on /ai-funnel`,
        edited_by: 'dashboard',
        edited_at: now,
      },
      { onConflict: 'table_name,row_id,field' },
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, event_uri: body.event_uri, status: body.status });
}

export async function DELETE(req: NextRequest) {
  const url = new URL(req.url);
  const eventUri = (url.searchParams.get('event_uri') || '').trim();
  if (!eventUri) {
    return NextResponse.json({ error: 'event_uri required' }, { status: 400 });
  }
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  const { error } = await sb
    .from('t16_overrides')
    .delete()
    .eq('table_name', TABLE)
    .eq('row_id', eventUri)
    .eq('field', FIELD);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
