// POST /api/sops/ceo-vault — add a CEO vault entry.

import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabaseAsync } from '@/lib/supabase/server';
import { pickFields, SOP_CEO_VAULT_FIELDS } from '@/lib/sop/admin';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const supa = await getServerSupabaseAsync();
  if (!supa) return NextResponse.json({ error: 'supabase_not_configured' }, { status: 500 });

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const row = pickFields(body, SOP_CEO_VAULT_FIELDS);
  if (!row.name)     return NextResponse.json({ error: 'name_required' },     { status: 400 });
  if (!row.category) return NextResponse.json({ error: 'category_required' }, { status: 400 });

  const { data, error } = await supa.from('t57_sop_ceo_vault').insert(row).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, row: data });
}
