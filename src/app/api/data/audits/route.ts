// GET  /api/data/audits          — list every t30_ai_roi_audits row
// POST /api/data/audits          — manual create (rare; usually the GHL
//                                   webhook does this)

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ rows: [], configured: false });

  // Sort by sort_order desc so manual drag-reordering works. Tie-break
  // on audit_date desc for any rows that share a sort_order.
  const { data, error } = await supa
    .from('t30_ai_roi_audits')
    .select('*')
    .order('sort_order', { ascending: false, nullsFirst: false })
    .order('audit_date', { ascending: false })
    .limit(1000);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ rows: data ?? [], configured: true });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const today = new Date().toISOString().slice(0, 10);
  const row = {
    audit_date: body.audit_date ?? today,
    client_name: body.client_name ?? '(unknown)',
    email: (body.email ?? '').toLowerCase(),
    deposit: body.deposit ?? 1000,
    status: body.status ?? 'Audit Pending',
    closer: body.closer ?? null,
    tier: body.tier ?? null,
    build_value: body.build_value ?? null,
  };
  if (!row.email) return NextResponse.json({ error: 'email_required' }, { status: 400 });

  // Upsert so re-adding the same (email, audit_date) doesn't 409 — this is
  // a manual-add flow used by closers, who occasionally try the same row twice.
  const { data, error } = await supa
    .from('t30_ai_roi_audits')
    .upsert(row, { onConflict: 'email,audit_date' })
    .select('id')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, id: data.id });
}
