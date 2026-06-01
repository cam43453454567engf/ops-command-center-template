// POST /api/sops/roles — create a new role.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { pickFields, SOP_ROLE_FIELDS } from '@/lib/sop/admin';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const row = pickFields(body, SOP_ROLE_FIELDS);

  if (!row.name)       return NextResponse.json({ error: 'name_required' },       { status: 400 });
  if (!row.department) return NextResponse.json({ error: 'department_required' }, { status: 400 });
  if (!row.icon)       row.icon  = '👤';
  if (!row.color)      row.color = '#3b82f6';
  // Auto-generate an invite code if not supplied — short, URL-safe random.
  if (!row.invite_code) row.invite_code = Math.random().toString(36).slice(2, 8);

  const { data, error } = await supa.from('t50_sop_roles').insert(row).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, row: data });
}
