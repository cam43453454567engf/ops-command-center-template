// PATCH  /api/marketing/concepts/:id   — flip approved bool
// DELETE /api/marketing/concepts/:id

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const body = await req.json().catch(() => null) as { approved?: boolean; title?: string; hook?: string; angle?: string; category?: string } | null;
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });

  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const update: Record<string, unknown> = {};
  if (typeof body.approved === 'boolean') update.approved = body.approved;
  if (typeof body.title    === 'string')  update.title = body.title;
  if (typeof body.hook     === 'string')  update.hook = body.hook;
  if (typeof body.angle    === 'string')  update.angle = body.angle;
  if (typeof body.category === 'string')  update.category = body.category;

  if (Object.keys(update).length === 0) return NextResponse.json({ error: 'no_editable_fields' }, { status: 400 });
  const { error } = await supa.from('t41_ad_concepts').update(update).eq('id', id);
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
  const { error } = await supa.from('t41_ad_concepts').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
