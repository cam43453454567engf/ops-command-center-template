// AI Funnel — actuals overrides.
//
// Pat 2026-05-11: every cell on /ai-funnel needs to be manually
// editable. For PROJECTION cells we update t31_ai_funnel_projections
// directly (see /api/main/ai-funnel/projections). For ACTUAL cells we
// can't update the source (t02_ads spend, t01_leads count, etc.) — so
// we store per-month overrides in t16_overrides and the read path
// layers them on top of the computed actual values.
//
// Storage shape (re-using the generic t16_overrides table):
//   table_name = 'ai_funnel_actual'
//   row_id     = month_year (YYYY-MM)
//   field      = metric name (e.g. 'ad_spend', 'total_leads', 'roas_cash')
//   corrected  = numeric value (stored as text in the column, parsed on read)
//
// API:
//   POST  { month_year, field, value, reason? }   → upsert override
//   POST  { month_year, field, value: null }      → delete override
//   DELETE ?month_year=&field=                   → delete override

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const TABLE = 'ai_funnel_actual';

function isValidMonth(m: string): boolean {
  return /^\d{4}-\d{2}$/.test(m);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as
    | { month_year?: string; field?: string; value?: number | null; reason?: string }
    | null;
  if (!body || !body.month_year || !isValidMonth(body.month_year) || !body.field) {
    return NextResponse.json({ error: 'month_year=YYYY-MM and field required' }, { status: 400 });
  }
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  // null/undefined value → delete the override
  if (body.value == null) {
    const { error } = await sb
      .from('t16_overrides')
      .delete()
      .eq('table_name', TABLE)
      .eq('row_id', body.month_year)
      .eq('field', body.field);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, deleted: true });
  }

  // Upsert override
  const now = new Date().toISOString();
  const { error } = await sb
    .from('t16_overrides')
    .upsert(
      {
        table_name: TABLE,
        row_id: body.month_year,
        field: body.field,
        corrected: String(body.value),
        reason: body.reason || `Manual override on /ai-funnel`,
        edited_by: 'dashboard',
        edited_at: now,
      },
      { onConflict: 'table_name,row_id,field' },
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const url = new URL(req.url);
  const month = (url.searchParams.get('month_year') || '').trim();
  const field = (url.searchParams.get('field') || '').trim();
  if (!isValidMonth(month) || !field) {
    return NextResponse.json({ error: 'month_year=YYYY-MM and field required' }, { status: 400 });
  }
  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  const { error } = await sb
    .from('t16_overrides')
    .delete()
    .eq('table_name', TABLE)
    .eq('row_id', month)
    .eq('field', field);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
