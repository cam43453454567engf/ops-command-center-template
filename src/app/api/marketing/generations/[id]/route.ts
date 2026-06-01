// GET    /api/marketing/generations/:id  — generation + concepts + scripts
// PATCH  /api/marketing/generations/:id  — update status / fields
// DELETE /api/marketing/generations/:id  — cascades to concepts + scripts

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const [{ data: gen, error: ge }, { data: concepts, error: ce }, { data: scripts, error: se }] = await Promise.all([
    supa.from('t40_ad_generations').select('*').eq('id', id).single(),
    supa.from('t41_ad_concepts').select('*').eq('generation_id', id).order('created_at', { ascending: true }),
    supa.from('t42_ad_scripts').select('*').eq('generation_id', id).order('created_at', { ascending: true }),
  ]);
  if (ge) return NextResponse.json({ error: ge.message }, { status: 404 });
  if (ce || se) return NextResponse.json({ error: (ce ?? se)?.message }, { status: 500 });

  return NextResponse.json({
    generation: gen,
    concepts:   concepts ?? [],
    scripts:    scripts ?? [],
  });
}

const EDITABLE_FIELDS = new Set(['name', 'ad_type', 'quantity', 'category', 'industry', 'notes', 'status', 'error']);

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const update: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (EDITABLE_FIELDS.has(k)) update[k] = v === '' ? null : v;
  }
  if (Object.keys(update).length === 0) return NextResponse.json({ error: 'no_editable_fields' }, { status: 400 });

  const { error } = await supa.from('t40_ad_generations').update(update).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });
  const { error } = await supa.from('t40_ad_generations').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
