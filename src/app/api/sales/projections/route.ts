// Per-closer weekly projection targets. Backs the Closer Profile
// Projections tab.
//
// GET    /api/sales/projections?closer=<email>
//   Returns the target+actual grid for previous 4 + current + next 3 weeks.
//
// POST   /api/sales/projections
//   Body: { closer_email, week_start, cash_collected_target,
//           calls_shown_target, calls_closed_target, notes? }
//   Upserts the week's targets. set_by = 'manager' since this is the
//   internal (cookie-authed) entry point.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { computeCloserProjections, upsertCloserProjection } from '@/lib/sales/closer-projections';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const closer = (url.searchParams.get('closer') ?? '').trim();
  if (!closer) return NextResponse.json({ error: 'closer required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const result = await computeCloserProjections(sb, { closerEmail: closer });
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const closer = String(body.closer_email ?? '').trim();
  const week_start = String(body.week_start ?? '').trim();
  if (!closer || !week_start) return NextResponse.json({ error: 'closer_email + week_start required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const r = await upsertCloserProjection(sb, {
    closer_email: closer,
    week_start,
    // V2 inputs — when these are set, the lib derives blood/stretch +
    // cash/shown/closed targets server-side and stores the inputs as
    // JSON in the notes column.
    scheduled_calls_target: Number(body.scheduled_calls_target ?? 0),
    expected_show_pct:      Number(body.expected_show_pct ?? 0),
    expected_close_pct:     Number(body.expected_close_pct ?? 0),
    uf_cash_pct:            Number(body.uf_cash_pct ?? 0),
    unit_price:             Number(body.unit_price ?? 0),
    performance_notes:      String(body.performance_notes ?? ''),
    // Legacy direct targets — still accepted for back-compat with any
    // older client that doesn't send V2 inputs.
    cash_collected_target: Number(body.cash_collected_target ?? 0),
    calls_shown_target:    Number(body.calls_shown_target ?? 0),
    calls_closed_target:   Number(body.calls_closed_target ?? 0),
    blood_units:   Number(body.blood_units   ?? 0),
    blood_cash:    Number(body.blood_cash    ?? 0),
    stretch_units: Number(body.stretch_units ?? 0),
    stretch_cash:  Number(body.stretch_cash  ?? 0),
    set_by: 'manager',
    notes: body.notes ?? null,
  });
  if (!r.ok) {
    return NextResponse.json(
      { error: r.error, schema_missing: r.schema_missing },
      { status: r.schema_missing ? 503 : 500 },
    );
  }
  return NextResponse.json({ ok: true });
}
