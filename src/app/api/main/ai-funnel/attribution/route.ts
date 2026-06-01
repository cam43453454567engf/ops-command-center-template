// AI Funnel — paid-AI attribution overrides (EMAIL-KEYED).
//
// Pat 2026-05-11/12: rewrote to key overrides by EMAIL not lead_id.
// The lead_id approach was buggy because emails can map to multiple t01
// rows (a real GHL contact + a Calendly stub + a manual-attribution stub),
// and the override-vs-pool lookup picked an arbitrary one. Result: clicks
// fired but the count didn't move because the override row's id didn't
// match the id the funnel computation later resolved for that email.
//
// Storage (t16_overrides):
//   table_name = 'paid_ai_override'
//   row_id     = lowercased trimmed email
//   field      = 'classification'
//   corrected  = 'paid_ai' | 'organic'
//
// API:
//   POST   { email, classification: 'paid_ai' | 'organic' }
//          → upsert override
//   DELETE ?email=…  → remove an override
//   GET    → { classifications: { [email]: 'paid_ai'|'organic' } }

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const TABLE = 'paid_ai_override';
const FIELD = 'classification';
const VALID = new Set(['paid_ai', 'organic']);

function normalizeEmail(e: string | null | undefined): string {
  return (e ?? '').toLowerCase().trim();
}

export async function GET() {
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  const { data, error } = await sb
    .from('t16_overrides')
    .select('row_id, corrected')
    .eq('table_name', TABLE)
    .eq('field', FIELD)
    .limit(50000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const classifications: Record<string, 'paid_ai' | 'organic'> = {};
  for (const r of (data ?? []) as Array<{ row_id: string; corrected: string }>) {
    if (r.corrected === 'paid_ai' || r.corrected === 'organic') {
      classifications[r.row_id] = r.corrected;
    }
  }
  return NextResponse.json({ classifications });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as
    | { email?: string; classification?: string; reason?: string }
    | null;

  const email = normalizeEmail(body?.email);
  if (!email) {
    return NextResponse.json({ error: 'email required' }, { status: 400 });
  }
  if (!body?.classification || !VALID.has(body.classification)) {
    return NextResponse.json(
      { error: "classification must be 'paid_ai' or 'organic'" },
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
        row_id: email,
        field: FIELD,
        corrected: body.classification,
        reason: body.reason || `Manual attribution tag on /ai-funnel`,
        edited_by: 'dashboard',
        edited_at: now,
      },
      { onConflict: 'table_name,row_id,field' },
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, email, classification: body.classification });
}

export async function DELETE(req: NextRequest) {
  const url = new URL(req.url);
  const email = normalizeEmail(url.searchParams.get('email'));
  if (!email) {
    return NextResponse.json({ error: 'email required' }, { status: 400 });
  }
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  const { error } = await sb
    .from('t16_overrides')
    .delete()
    .eq('table_name', TABLE)
    .eq('row_id', email)
    .eq('field', FIELD);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
