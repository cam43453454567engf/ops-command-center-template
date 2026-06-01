// Token-authed mirror of /api/sales/projections.
//
// GET  /api/sales/projections/public?t=<share_token>
// POST /api/sales/projections/public?t=<share_token>
//   Closer-scope token: can set their own targets (set_by='closer').
//   Manager-scope token: must include &closer=<email>; set_by='manager'.

import { NextRequest, NextResponse } from 'next/server';
import { resolveShareTokenFull } from '@/lib/hotlist/validate-share-token';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { computeCloserProjections, upsertCloserProjection } from '@/lib/sales/closer-projections';

export const dynamic = 'force-dynamic';

async function resolveAuth(token: string | null, closerParam: string | null) {
  if (!token) return { error: 'token required', status: 400 } as const;
  const auth = await resolveShareTokenFull(token);
  if (!auth) return { error: 'invalid_token', status: 401 } as const;
  if (auth.scope === 'closer') {
    return { closerEmail: auth.closer_email, setBy: 'closer' } as const;
  }
  const closer = (closerParam ?? '').trim();
  if (!closer) return { error: 'closer required for manager scope', status: 400 } as const;
  return { closerEmail: closer, setBy: 'manager' } as const;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get('t');
  const auth = await resolveAuth(token, url.searchParams.get('closer'));
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const result = await computeCloserProjections(sb, { closerEmail: auth.closerEmail });
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const token = url.searchParams.get('t');
  const auth = await resolveAuth(token, url.searchParams.get('closer'));
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await req.json().catch(() => ({}));
  const week_start = String(body.week_start ?? '').trim();
  if (!week_start) return NextResponse.json({ error: 'week_start required' }, { status: 400 });

  const sb = await getServerSupabaseAsync();
  if (!sb) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const r = await upsertCloserProjection(sb, {
    closer_email: auth.closerEmail,
    week_start,
    // V2 SOP inputs (see /api/sales/projections for the full description)
    scheduled_calls_target: Number(body.scheduled_calls_target ?? 0),
    expected_show_pct:      Number(body.expected_show_pct ?? 0),
    expected_close_pct:     Number(body.expected_close_pct ?? 0),
    uf_cash_pct:            Number(body.uf_cash_pct ?? 0),
    unit_price:             Number(body.unit_price ?? 0),
    performance_notes:      String(body.performance_notes ?? ''),
    // Legacy
    cash_collected_target: Number(body.cash_collected_target ?? 0),
    calls_shown_target:    Number(body.calls_shown_target ?? 0),
    calls_closed_target:   Number(body.calls_closed_target ?? 0),
    blood_units:   Number(body.blood_units   ?? 0),
    blood_cash:    Number(body.blood_cash    ?? 0),
    stretch_units: Number(body.stretch_units ?? 0),
    stretch_cash:  Number(body.stretch_cash  ?? 0),
    set_by: auth.setBy,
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
