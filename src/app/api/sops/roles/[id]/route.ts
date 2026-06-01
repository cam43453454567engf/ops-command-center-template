// PATCH  /api/sops/roles/:id  — edit role
// DELETE /api/sops/roles/:id  — delete role (also nulls out role_id on
//                               any team_member that referenced it,
//                               via the FK's ON DELETE SET NULL)

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { pickFields, SOP_ROLE_FIELDS } from '@/lib/sop/admin';

export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const update = pickFields(body, SOP_ROLE_FIELDS);
  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'no_editable_fields' }, { status: 400 });
  }
  update.updated_at = new Date().toISOString();

  const { error } = await supa.from('t50_sop_roles').update(update).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const { error } = await supa.from('t50_sop_roles').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
